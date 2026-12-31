// 2026-12-31 作業員W2（台帳 #2097・竹内さんの答え 2415b490／KB 7149d0c6「回全体が OpenAI の試験では、審査の事情を含む材料も OpenAI に送ってよい」・統括役 12/30 23時台「(1) で作ってください」）:
//   試験で回全体が OpenAI（EXAM_BRAIN_PROVIDER と EXAM_WRITER_PROVIDER がどちらも openai）の時の出口の包み（llm-alt-provider の examScreen*）。止める事:
//   ① (網) 網に当たると止めていた4つの名札（aix_desk_consult・aix_desk_command・final_check_anomaly_scan・final_check_revision）は本番と同じ OpenAI のモデルへ
//   ② (箱) 返信の入口が審査の事情だけで付けた blocked（箱の screeningOnlyBlocked）: 書き手（申込以降の印）→ 試験の書き手・ブレイン → 試験のブレイン・ほか → 本番と同じモデル。
//      入口の係と、本番に OpenAI の道が無い名札は今まで通り止める
//   ③ 変えない事: 申込以降そのもの（箱の印なし）・blocked だけ（箱の印なし）・4つの外の名札の網は止める／網に当たらない番は DeepSeek／DeepSeek には審査の事情を決して出さない／
//      今までの道（書き手・ブレインの網＝試験の書き手・ブレイン）はそのまま／新しい道の OpenAI が失敗しても Claude に戻さない
//   ④ 録音（統括役「録音の鍵に送り先を足してください（または録らない）」）: 新しい道の答えは録らない＝後の DeepSeek の probe・replay の回が引かない（止まるはずの番が答えを持たない）。
//      網に当たらない番・今までの道は今まで通り録る。呼んだ数と控えの行は残す（録っていない印 noRec つき）
//   ⑤ 形: 新しい道は testMode の中だけ・申込以降の行と時刻の線の行の順・答えの印は本の try の return の直前・generate-reply の箱の1行は if (hit) の中の1か所・録音の飛ばしは数えた後で書く前
// 実行: npx tsx app/lib/__tests__/llm-alt-provider-exam-screen.test.ts（偽物の fetch・LLM も DB も使わない・作り文だけ）
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CutoffMark } from "../post-apply";
import type { CassetteStats, CassetteMode } from "../../../scripts/lib/llm-cassette";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy";
process.env.LLM_TEST_MODE = "deepseek-all";
const _env = process.env as Record<string, string | undefined>;
for (const k of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NODE_ENV", "LLM_TEST_ALLOW_INTAKE_OPENAI", "LLM_TEST_ALLOW_CLAUDE", "LLM_TEST_FINAL_CLAUDE", "LLM_TEST_DS_MODEL_BY_ACTION",
  "EXAM_OPENAI_SPARE", "EXAM_OPENAI_SPARE_MAX_CALLS", "EXAM_OPENAI_SPARE_PROBLEMS", "EXAM_OPENAI_SPARE_NOW", "EXAM_CONDUCTOR_PROVIDER", "EXAM_BRAIN_MODEL", "EXAM_WRITER_MODEL",
  "LLM_BUDGET_ROLE_MODELS", "LLM_BUDGET_EXTRA", "BRAIN_OPENAI_MODEL", "SCREENING_PII_CLAUDE", "LLM_ALT_PII_GATE", "OPENAI_PROFILE_WRITER", "EXAM_CASSETTE_NEAR_INDEX", "DEEPSEEK_MODEL", "LLM_ALT_DEEPSEEK_KEY"]) delete _env[k];
process.env.EXAM_BRAIN_PROVIDER = "openai";
process.env.EXAM_WRITER_PROVIDER = "openai";
process.env.OPENAI_API_KEY = "dummy";
process.env.DEEPSEEK_API_KEY = "dummy";
process.env.LLM_USAGE_RECORD = "off";

const HAIKU = "claude-haiku-4-5", SONNET = "claude-sonnet-5", SONNET55 = "claude-sonnet-5-5";
const SENS = "【お客様の今の番】\n夜の仕事をしているので審査が心配です";
const PLAIN = "【お客様の今の番】\n梅田まで30分以内で探しています";
const YUMA2 = "d040f80a-4fae-4fd0-abca-66eb2630906f";
const ANTH = "https://api.anthropic.com/v1/messages";

const calls = { openai: 0, deepseek: 0, anthropic: 0 };
const models: string[] = [];
const dsBodies: string[] = [];
let seq = 0;
let openaiStatus = 200;
const okJson = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const body = String(init?.body ?? "");
  if (url.includes("api.openai.com")) {
    calls.openai++; seq++;
    let m = ""; try { m = String((JSON.parse(body) as { model?: string }).model); } catch { /* */ }
    models.push(m);
    if (openaiStatus !== 200) return okJson({ error: { message: "作り文の失敗" } }, openaiStatus);
    return okJson({ id: `oa-${seq}`, model: m, choices: [{ message: { content: `作り文の答え OA${seq}` }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } });
  }
  if (url.includes("api.deepseek.com")) { calls.deepseek++; seq++; dsBodies.push(body); return okJson({ id: `ds-${seq}`, model: "deepseek-v4-pro", choices: [{ message: { content: `作り文の答え DS${seq}` }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.anthropic.com")) { calls.anthropic++; return okJson({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 1 } }); }
  return okJson([]);
}) as typeof fetch;
const reset = () => { calls.openai = 0; calls.deepseek = 0; calls.anthropic = 0; models.length = 0; };

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e instanceof Error ? e.message : String(e)}`); } }
async function ta(name: string, fn: () => Promise<void>) { try { await fn(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e instanceof Error ? e.message : String(e)}`); } }

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Opt = { model?: string; post?: boolean; scope?: { mark: CutoffMark | null; screeningOnlyBlocked?: boolean } };

/** 形の点検（⑤）: 最初に外れた訳（合っていれば null）。悪い入力を止める自己点検は下 */
function shapeWhy(s: { alt: string; gr: string; cas: string; sc: string }): string | null {
  const a = s.alt;
  const piiDef = a.indexOf("    const piiPassToOpenAI = (why: string): boolean => {");
  const scopeAt = a.indexOf("    const examScope = cfg.testMode ? examScreenScopeTarget(cfg, routeName, scope, ");
  if (scopeAt < 0 || a.split("examScreenScopeTarget(cfg, routeName, scope, ").length !== 2) return "(箱) の相手を testMode の中で1回だけ決めていない";
  const passAt = a.indexOf("    const examScreenPass = (why: string): boolean => {\n      if (!examScope) return false;\n");
  if (passAt < 0) return "(箱) を通す関数が、相手の無い時に何もしない形でない";
  const postAt = a.indexOf(`    if (postApplyHere && !piiPassToOpenAI("申込以降") && !examScreenPass("`);
  const postLineEnd = postAt < 0 ? -1 : a.indexOf("\n", postAt);
  if (postAt < 0 || !a.slice(postAt, postLineEnd).includes(`)) return toClaude("申込以降の会話（`)) return "申込以降の行が「個人情報の越え → (箱) → 止める」の形でない";
  const altAt = a.indexOf(`    if (!budgetTarget && !shouldRouteAlt(cfg, routeName, sysHead)) return toClaude("LLM_ALT_ACTIONS に無い名札");`);
  const gateAt = a.indexOf("    if (gate !== \"route\" && !piiPassToOpenAI(`時刻の線（${gate}）`) && !(gate === \"claude:blocked\" && examScreenPass(`時刻の線（${gate}）`))) {");
  if (gateAt < 0) return "時刻の線の行が「blocked の時だけ (箱) を通す」形でない";
  if (!(piiDef >= 0 && piiDef < scopeAt && scopeAt < passAt && passAt < postAt && postAt < altAt && altAt < gateAt)) return "並びが 個人情報の越え → (箱) の相手 → 通す関数 → 申込以降の行 → 名札の行 → 時刻の線の行 でない";
  const otherAt = a.indexOf("      const examOther = sens && cfg.testMode ? examScreenOtherOf(cfg, routeName, examScope, ");
  if (otherAt < gateAt || a.split("examScreenOtherOf(cfg, routeName, examScope, ").length !== 2) return "(網) の相手を網に当たった時（testMode の中）に1回だけ決めていない";
  const roleAt = a.indexOf("      const examRoleOa = sens && cfg.testMode ? (isWriterRouteName(routeName) ? cfg.examWriter : isBrainRouteName(routeName) ? cfg.examBrain : examOther?.target) ?? null : null;");
  if (roleAt < otherAt) return "書き手・ブレインの外の名札の相手が (網)・(箱) の相手でない（examRoleOa）";
  const setAt = a.indexOf("        budgetTarget = { ...cfg, ...examRoleOa, routes: new Map() }; budgetFallback = false;\n        if (examOther) examPath.v = examOther.path;", roleAt);
  if (setAt < 0) return "網の道で回した時に新しい道の印を付けていない";
  const markLine = "      if (examPath.v) examScreenRouteByRes.set(res, examPath.v);";
  const markAt = a.indexOf(markLine);
  if (markAt < 0 || a.split("examScreenRouteByRes.set(").length !== 2) return "答えの印を1か所で付けていない";
  if (!a.startsWith(`${markLine} `, markAt) && !a.startsWith(`${markLine}\n`, markAt)) return "答えの印の行の形が違う";
  const afterMark = a.indexOf("\n", markAt);
  if (!a.startsWith("\n      return res;\n    } catch (e) {", afterMark)) return "答えの印が本の try の return の直前にない";
  // generate-reply: 箱の1行は if (hit) の中の1か所だけ
  const grLines = s.gr.split("\n").filter((l) => l.includes("screeningOnlyBlocked"));
  if (grLines.length !== 1) return `generate-reply の箱の印が1行でない（${grLines.length}行）`;
  if (!grLines[0].trimStart().startsWith("if (!altPostApply) setDeepseekScope({ screeningOnlyBlocked: true });")) return "generate-reply の箱の1行が「申込以降でない時だけ箱に置く」形でない";
  const hitAt = s.gr.indexOf("    if (hit) {\n      deepseekBlocked = true;\n");
  const lineAt = s.gr.indexOf(grLines[0]);
  const logAt = s.gr.indexOf(`tag: "screening-sensitive:claude"`, hitAt);
  if (hitAt < 0 || !(hitAt < lineAt && lineAt < logAt)) return "generate-reply の箱の1行が審査の事情で blocked にした所（if (hit) の中）にない";
  if (s.sc.split("screeningOnlyBlocked?: boolean;").length !== 2) return "箱の型に screeningOnlyBlocked が1つでない";
  // 録音: 録らない印は記録の枝の中・数えた後・書く前
  const c = s.cas;
  const okAt = c.indexOf("    if (res.status >= 200 && res.status < 300) {");
  const elseAt = c.indexOf("    } else { bump(action, (t) => t.real++);", okAt);
  const noRecAt = c.indexOf("      const noRec = examScreenRouteOf(res);", okAt);
  const bumpAt = c.indexOf("        bump(action, (t) => { t.real++; t.realUsd += usd; });", noRecAt);
  const skipAt = c.indexOf("        if (noRec) return;", bumpAt);
  const curAt = c.indexOf("        const cur = readEntry(o.dir, key);", noRecAt);
  if (okAt < 0 || noRecAt < 0 || elseAt < 0 || noRecAt > elseAt) return "録音の記録の枝で新しい道の答えかを見ていない";
  if (!(bumpAt > noRecAt && skipAt > bumpAt && curAt > skipAt && curAt < elseAt)) return "録らない飛ばしが「数えた後・録る前」にない";
  return null;
}

async function main() {
  const alt = await import("../llm-alt-provider");
  const recorder = await import("../llm-usage-recorder");
  const sc = await import("../deepseek-scope");
  const budget = await import("../llm-budget-route");
  const overLine = await import("../budget-over-line");
  const cas = await import("../../../scripts/lib/llm-cassette");

  const OA = (model: string) => ({ provider: "openai" as const, endpoint: alt.OPENAI_CHAT_ENDPOINT, apiKey: "k", model });
  const DS = { provider: "deepseek" as const, endpoint: "https://api.deepseek.com/chat/completions", apiKey: "k", model: "deepseek-v4-pro" };
  const ALL = { testMode: "deepseek-all" as const, examBrain: OA("gpt-6.2-sol"), examWriter: OA("gpt-6.2-sol") };

  console.log("純関数: 回全体が OpenAI か（examAllOpenai）");
  t("ブレインと書き手の両方が OpenAI の試験だけ true", () => {
    assert.equal(alt.examAllOpenai(ALL), true);
    assert.equal(alt.examAllOpenai({ ...ALL, examWriter: null }), false, "ブレインだけ");
    assert.equal(alt.examAllOpenai({ ...ALL, examBrain: null }), false, "書き手だけ");
    assert.equal(alt.examAllOpenai({ ...ALL, examWriter: DS }), false, "書き手が DeepSeek");
    assert.equal(alt.examAllOpenai({ ...ALL, testMode: null }), false, "本番（testMode が無い）");
    assert.equal(alt.examAllOpenai({ testMode: "deepseek-all" }), false, "相手の欄が無い");
  });
  console.log("純関数: 本番と同じモデル（examProductionOpenaiModelOf）");
  t("予算の表 → 線を越えた時の表の順・本番に道の無い名札は null", () => {
    const m = (n: string | null, cm: string | null, env: Record<string, string> = {}) => alt.examProductionOpenaiModelOf(n, cm, env);
    assert.equal(m("aix_desk_consult", HAIKU), "gpt-6-luna");
    assert.equal(m("aix_desk_command", HAIKU), "gpt-6-luna");
    assert.equal(m("final_check_anomaly_scan", HAIKU), "gpt-6-luna");
    assert.equal(m("final_check_revision", SONNET55), "gpt-6.2-sol", "書き直しは線を越えた時の表＝書き手のモデル");
    assert.equal(m("final_check_rule_check", SONNET), "gpt-6.1-terra", "Haiku でない確かめ＝final_check の係");
    assert.equal(m("aix_desk_consult", SONNET), "gpt-6.1-terra", "Haiku でない相談＝学びの係");
    assert.equal(m("aix_desk_consult", HAIKU, { LLM_BUDGET_ROLE_MODELS: "light=gpt-test-light" }), "gpt-test-light", "本番の係の表の書き換え（LLM_BUDGET_ROLE_MODELS）も同じに効く");
    assert.equal(m("final_check_revision", SONNET55, { LLM_BUDGET_ROLE_MODELS: "writer=gpt-test-writer" }), "gpt-test-writer");
    assert.equal(m("resolve_area", HAIKU), null, "スタッフが画面で待つ係＝本番は Claude のまま");
    assert.equal(m("property_image_read", SONNET), null, "物件の読み取り＝本番に OpenAI の道が無い");
    assert.equal(m("brain_fresh_claude", SONNET), null, "名前で Claude に固定した部品");
    assert.equal(m("property_rank", SONNET), null, "物件の判断（Claude に倒さない名札）＝本番は線を越えた時も OpenAI に回さない");
    assert.equal(m(null, HAIKU), null);
  });
  t("本番の振り分けの関数（予算の2つの枠・線を越えた時）と同じ答え", () => {
    const bc = budget.readBudgetConfig({});
    const rows: Array<[string, string]> = [["aix_desk_consult", HAIKU], ["aix_desk_command", HAIKU], ["final_check_anomaly_scan", HAIKU], ["final_check_rule_check", SONNET], ["final_check_context_check", HAIKU]];
    for (const [n, cm] of rows) {
      const d = budget.budgetDecision(n, null, bc, { claudeModel: cm, openaiUsd: 0 });
      assert.equal(d.route, "openai", n);
      assert.equal(alt.examProductionOpenaiModelOf(n, cm, {}), d.model, n);
    }
    const ol = overLine.overLinePick({ routeName: "final_check_revision", on: true, claudeSpendUsd: 999, lineUsd: 190, openaiUsd: 0, allowanceUsd: 500, stopShare: 0.95, hasImage: false, claudeModel: SONNET55, noClaudeFallback: false, models: {}, brainModel: null });
    assert.equal(ol.go, true, ol.why);
    assert.equal(alt.examProductionOpenaiModelOf("final_check_revision", SONNET55, {}), ol.model);
  });
  console.log("純関数: (網)・(箱) の相手");
  t("(網) 4つの名札だけ・回全体が OpenAI の試験だけ・宛先と鍵は書き手の相手から", () => {
    assert.deepEqual(alt.examScreenNetTarget(ALL, "aix_desk_consult", HAIKU, {}), { ...ALL.examWriter, model: "gpt-6-luna" });
    assert.deepEqual(alt.examScreenNetTarget(ALL, "final_check_revision", SONNET55, {}), { ...ALL.examWriter, model: "gpt-6.2-sol" });
    assert.equal(alt.examScreenNetTarget(ALL, "final_check_rule_check", SONNET, {}), null, "4つの外");
    assert.equal(alt.examScreenNetTarget({ ...ALL, examWriter: null }, "aix_desk_consult", HAIKU, {}), null, "回全体が OpenAI でない");
    assert.equal(alt.examScreenNetTarget({ ...ALL, testMode: null }, "aix_desk_consult", HAIKU, {}), null, "本番");
    assert.equal(alt.examScreenNetTarget(ALL, null, HAIKU, {}), null);
    assert.deepEqual([...alt.EXAM_SCREEN_NET_ACTIONS].sort(), ["aix_desk_command", "aix_desk_consult", "final_check_anomaly_scan", "final_check_revision"]);
  });
  t("(箱) 箱の印がある時だけ・書き手＝試験の書き手・ブレイン＝試験のブレイン・入口の係は null・ほか＝本番と同じモデル", () => {
    const S = { screeningOnlyBlocked: true };
    assert.equal(alt.examScreenScopeTarget(ALL, "reply_generate", S, SONNET, {}), ALL.examWriter);
    assert.equal(alt.examScreenScopeTarget(ALL, "brain_fresh", S, SONNET, {}), ALL.examBrain);
    assert.equal(alt.examScreenScopeTarget(ALL, "conductor_intake", S, SONNET, {}), null, "入口の係は入口の道だけ（#2064 の書面）");
    assert.deepEqual(alt.examScreenScopeTarget(ALL, "final_check_rule_check", S, SONNET, {}), { ...ALL.examWriter, model: "gpt-6.1-terra" });
    assert.equal(alt.examScreenScopeTarget(ALL, "resolve_area", S, HAIKU, {}), null, "本番に OpenAI の道が無い名札");
    assert.equal(alt.examScreenScopeTarget(ALL, "reply_generate", {}, SONNET, {}), null, "箱の印なし");
    assert.equal(alt.examScreenScopeTarget(ALL, "reply_generate", { screeningOnlyBlocked: false }, SONNET, {}), null, "箱の印が false");
    assert.equal(alt.examScreenScopeTarget(ALL, "reply_generate", undefined, SONNET, {}), null, "箱の外");
    assert.equal(alt.examScreenScopeTarget({ ...ALL, examWriter: null }, "brain_fresh", S, SONNET, {}), null, "回全体が OpenAI でない");
    assert.equal(alt.examScreenScopeTarget({ ...ALL, testMode: null }, "final_check_rule_check", S, SONNET, {}), null, "本番");
  });
  t("網に当たった番の相手（examScreenOtherOf）: 書き手・ブレインは今までの道（null）・(箱) が先・無ければ (網)・どちらも無ければ null", () => {
    const sT = { ...ALL.examWriter, model: "gpt-x" };
    assert.equal(alt.examScreenOtherOf(ALL, "reply_generate", sT, SONNET, {}), null);
    assert.equal(alt.examScreenOtherOf(ALL, "brain_full", sT, SONNET, {}), null);
    assert.deepEqual(alt.examScreenOtherOf(ALL, "final_check_anomaly_scan", sT, HAIKU, {}), { target: sT, path: "scope" });
    assert.deepEqual(alt.examScreenOtherOf(ALL, "final_check_anomaly_scan", null, HAIKU, {}), { target: { ...ALL.examWriter, model: "gpt-6-luna" }, path: "net" });
    assert.equal(alt.examScreenOtherOf(ALL, "final_check_rule_check", null, SONNET, {}), null, "4つの外で箱の印なし＝今まで通り止める");
    assert.equal(alt.examScreenOtherOf({ ...ALL, examWriter: null }, "aix_desk_consult", null, HAIKU, {}), null, "回全体が OpenAI でない");
  });

  // ── 出口の包み（回全体が OpenAI の試験の env で入れる） ──
  globalThis.fetch = stub;
  assert.ok(alt.installAltProvider({ ...process.env, LLM_ALT_PROVIDER: "deepseek", LLM_USAGE_RECORD: "off" } as Record<string, string>), "試験の包みが入る");
  const wrapped: FetchLike = globalThis.fetch;
  const initOf = (action: string, text: string, o: Opt = {}): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json", [recorder.LLM_ACTION_HEADER]: action, [recorder.LLM_CONVERSATION_HEADER]: YUMA2, ...(o.post ? { [recorder.LLM_POST_APPLY_HEADER]: "1" } : {}) },
    body: JSON.stringify({ model: o.model ?? SONNET, max_tokens: 50, system: "テスト", messages: [{ role: "user", content: text }] }),
  });
  const send = (action: string, text: string, o: Opt = {}, f: FetchLike = wrapped): Promise<Response> => {
    const go = () => f(ANTH, initOf(action, text, o));
    const sp = o.scope;
    return sp ? sc.runInDeepseekScope(() => { sc.setDeepseekScope({ conversationId: YUMA2, ...sp }); return go(); }) : go();
  };
  const blocked = async (p: Promise<Response>) => { try { await p; return false; } catch (e) { return e instanceof Error && /LLM_TEST_MODE=deepseek-all/.test(e.message); } };
  const BLK: Opt["scope"] = { mark: { kind: "blocked" }, screeningOnlyBlocked: true };

  console.log("① (網) 4つの名札は本番と同じ OpenAI のモデル");
  await ta("網に当たる4つの名札 → OpenAI（Luna・Luna・Luna・Sol）・答えに新しい道の印 net・DeepSeek と Claude は 0", async () => {
    reset();
    const rows: Array<[string, string]> = [["aix_desk_consult", HAIKU], ["aix_desk_command", HAIKU], ["final_check_anomaly_scan", HAIKU], ["final_check_revision", SONNET55]];
    for (const [n, cm] of rows) {
      const r = await send(n, SENS, { model: cm });
      assert.equal(r.status, 200, n);
      assert.equal(alt.examScreenRouteOf(r), "net", n);
    }
    assert.deepEqual(calls, { openai: 4, deepseek: 0, anthropic: 0 });
    assert.deepEqual(models, ["gpt-6-luna", "gpt-6-luna", "gpt-6-luna", "gpt-6.2-sol"]);
  });

  console.log("② (箱) 審査の事情だけで blocked にした番");
  await ta("書き手（申込以降の印）→ 試験の書き手・ブレイン → 試験のブレイン・ほか → 本番と同じモデル・印 scope", async () => {
    reset();
    const rs = [
      await send("reply_generate", SENS, { post: true, scope: BLK }),
      await send("reply_generate", PLAIN, { post: true, scope: BLK }),
      await send("brain_fresh", PLAIN, { scope: BLK }),
      await send("final_check_rule_check", PLAIN, { scope: BLK }),
      await send("final_check_anomaly_scan", SENS, { model: HAIKU, scope: BLK }),
    ];
    assert.deepEqual(rs.map((r) => `${r.status}:${alt.examScreenRouteOf(r)}`), ["200:scope", "200:scope", "200:scope", "200:scope", "200:scope"]);
    assert.deepEqual(models, ["gpt-6.2-sol", "gpt-6.2-sol", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"]);
    assert.deepEqual(calls, { openai: 5, deepseek: 0, anthropic: 0 });
  });
  await ta("入口の係・本番に OpenAI の道が無い名札は、箱の印があっても止める", async () => {
    reset();
    assert.equal(await blocked(send("conductor_intake", PLAIN, { scope: BLK })), true, "入口の係");
    assert.equal(await blocked(send("resolve_area", PLAIN, { model: HAIKU, scope: BLK })), true, "スタッフが画面で待つ係");
    assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  });

  console.log("③ 変えない事");
  await ta("申込以降そのもの・blocked だけ・4つの外の名札の網は今まで通り止める", async () => {
    reset();
    assert.equal(await blocked(send("reply_generate", SENS, { post: true, scope: { mark: { kind: "blocked" } } })), true, "申込以降そのもの（箱の印なし）");
    assert.equal(await blocked(send("reply_generate", PLAIN, { post: true })), true, "申込以降の印だけ（箱の外）");
    assert.equal(await blocked(send("final_check_rule_check", PLAIN, { scope: { mark: { kind: "blocked" } } })), true, "blocked だけ（箱の印なし）");
    assert.equal(await blocked(send("final_check_rule_check", PLAIN, { scope: { mark: { kind: "blocked" }, screeningOnlyBlocked: false } })), true, "箱の印が false");
    assert.equal(await blocked(send("final_check_rule_check", SENS)), true, "4つの外の名札の網");
    assert.equal(await blocked(send("final_check_context_check", SENS, { model: HAIKU })), true, "4つの外の名札の網（Haiku）");
    assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  });
  await ta("網に当たらない番は DeepSeek（印なし）・今までの道（書き手・ブレインの網）は試験の書き手・ブレインのまま（印なし）", async () => {
    reset();
    const p1 = await send("aix_desk_consult", PLAIN, { model: HAIKU });
    const p2 = await send("final_check_rule_check", PLAIN, { scope: { mark: { kind: "all" }, screeningOnlyBlocked: true } });
    assert.deepEqual(calls, { openai: 0, deepseek: 2, anthropic: 0 });
    assert.equal(alt.examScreenRouteOf(p1), null);
    assert.equal(alt.examScreenRouteOf(p2), null, "箱の印があっても線が route で網に当たらない番は今まで通り");
    const e1 = await send("reply_generate", SENS);
    const e2 = await send("brain_full", SENS);
    assert.deepEqual([e1.status, e2.status], [200, 200]);
    assert.equal(alt.examScreenRouteOf(e1), null, "今までの道＝印なし（今まで通り録る）");
    assert.equal(alt.examScreenRouteOf(e2), null);
    assert.deepEqual(calls, { openai: 2, deepseek: 2, anthropic: 0 });
  });
  await ta("新しい道の OpenAI が失敗しても Claude に戻さない（失敗のまま・(網) も (箱) も）", async () => {
    reset(); openaiStatus = 400;
    let threw = 0;
    try { await send("aix_desk_consult", SENS, { model: HAIKU }); } catch { threw++; }
    try { await send("final_check_rule_check", PLAIN, { scope: BLK }); } catch { threw++; }
    try { await send("reply_generate", PLAIN, { post: true, scope: BLK }); } catch { threw++; }
    openaiStatus = 200;
    assert.equal(threw, 3);
    assert.deepEqual(calls, { openai: 3, deepseek: 0, anthropic: 0 });
  });
  t("DeepSeek には審査の事情を一度も出していない", () => assert.ok(dsBodies.length > 0 && dsBodies.every((b) => !b.includes("夜の仕事")), String(dsBodies.length)));

  console.log("④ 録音: 新しい道の答えは録らない・ほかは今まで通り録る");
  const tmp = (p: string) => mkdtempSync(join(tmpdir(), p));
  const dirA = tmp("exam-screen-cas-a-"), dirB = tmp("exam-screen-cas-b-");
  const statsOf = (mode: CassetteMode, dir: string): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
  const quiet = () => {};
  const ALL_OA_ENV = { LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" };
  const DS_ENV = { LLM_TEST_MODE: "deepseek-all" };
  const entriesOf = (dir: string): Array<{ action: string | null; models: string[] }> => {
    const out: Array<{ action: string | null; models: string[] }> = [];
    for (const sub of readdirSync(dir)) {
      if (sub.startsWith("_")) continue;
      const d = join(dir, sub);
      if (!statSync(d).isDirectory()) continue;
      for (const f of readdirSync(d)) {
        if (!f.endsWith(".json")) continue;
        const e = JSON.parse(readFileSync(join(d, f), "utf8")) as { action: string | null; responses: Array<{ usage?: { model?: string | null } }> };
        out.push({ action: e.action, models: e.responses.map((r) => String(r.usage?.model ?? "")) });
      }
    }
    return out.sort((x, y) => String(x.action).localeCompare(String(y.action)));
  };
  await ta("回全体が OpenAI の回: (網)・(箱) の答えは呼ぶ（数える・控えの行に noRec）が録らない", async () => {
    cas.setCassetteTag({ problem: "q2097a", rep: "1" });
    const st = statsOf("replay", dirA);
    const cfA = cas.makeCassetteFetch(wrapped, { mode: "replay", dir: dirA, stats: st, env: ALL_OA_ENV, log: quiet, envFp: "", transportFp: "" });
    reset();
    const rs = [
      await send("aix_desk_consult", SENS, { model: HAIKU }, cfA),
      await send("reply_generate", SENS, { post: true, scope: BLK }, cfA),
      await send("final_check_rule_check", PLAIN, { scope: BLK }, cfA),
    ];
    for (const r of rs) await r.text();
    await cas.flushCassette();
    assert.deepEqual(calls, { openai: 3, deepseek: 0, anthropic: 0 });
    assert.deepEqual(entriesOf(dirA), [], "新しい道の答えは録らない");
    assert.equal(st.total.real, 3, "呼んだ数は数える");
    assert.deepEqual(cas.cassetteCallsOf("q2097a", "1").map((c) => `${c.src}:${c.noRec ?? ""}`), ["record:net", "record:scope", "record:scope"], "控えの行は残す（録っていない印つき）");
  });
  await ta("後の DeepSeek の回（probe・replay）は新しい道の答えを引かない＝今まで通り止まる", async () => {
    cas.setCassetteTag({ problem: "q2097a", rep: "1" });
    let innerN = 0;
    const blockInner: FetchLike = async () => { innerN++; throw new Error("作り文: DeepSeek の回の歯止めで止まる"); };
    const cfP = cas.makeCassetteFetch(blockInner, { mode: "probe", dir: dirA, stats: statsOf("probe", dirA), env: DS_ENV, log: quiet, envFp: "", transportFp: "" });
    const p1 = await cfP(ANTH, initOf("aix_desk_consult", SENS, { model: HAIKU }));
    const p2 = await cfP(ANTH, initOf("reply_generate", SENS, { post: true }));
    const p3 = await cfP(ANTH, initOf("final_check_rule_check", PLAIN));
    assert.deepEqual([p1.status, p2.status, p3.status], [400, 400, 400], "probe: 引ける録音が無い＝stub を返さず止める");
    assert.deepEqual([p1, p2, p3].map((r) => r.headers.get("x-llm-cassette-stub")), [null, null, null]);
    const cfR = cas.makeCassetteFetch(blockInner, { mode: "replay", dir: dirA, stats: statsOf("replay", dirA), env: DS_ENV, log: quiet, envFp: "", transportFp: "" });
    let threw = false;
    try { await cfR(ANTH, initOf("aix_desk_consult", SENS, { model: HAIKU })); } catch { threw = true; }
    assert.equal(threw, true, "replay: 録音が無い＝内側へ（今まで通り止まる）");
    assert.equal(innerN, 1);
  });
  await ta("網に当たらない番・今までの道（書き手の網）は今まで通り録る・同じ要求は再生する", async () => {
    cas.setCassetteTag({ problem: "q2097b", rep: "1" });
    const cfB = cas.makeCassetteFetch(wrapped, { mode: "replay", dir: dirB, stats: statsOf("replay", dirB), env: ALL_OA_ENV, log: quiet, envFp: "", transportFp: "" });
    reset();
    for (const r of [await send("aix_desk_consult", PLAIN, { model: HAIKU }, cfB), await send("reply_generate", SENS, {}, cfB)]) await r.text();
    await cas.flushCassette();
    assert.deepEqual(calls, { openai: 1, deepseek: 1, anthropic: 0 });
    assert.deepEqual(entriesOf(dirB), [{ action: "aix_desk_consult", models: ["deepseek-v4-pro"] }, { action: "reply_generate", models: ["gpt-6.2-sol"] }]);
    cas.setCassetteTag({ problem: "q2097b", rep: "1" });
    const cfB2 = cas.makeCassetteFetch(wrapped, { mode: "replay", dir: dirB, stats: statsOf("replay", dirB), env: ALL_OA_ENV, log: quiet, envFp: "", transportFp: "" });
    reset();
    const again = await send("aix_desk_consult", PLAIN, { model: HAIKU }, cfB2);
    assert.equal(again.headers.get("x-llm-cassette"), "replay");
    assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 }, "再生＝呼ばない");
  });
  rmSync(dirA, { recursive: true, force: true }); rmSync(dirB, { recursive: true, force: true });

  console.log("⑤ 形（新しい道は testMode の中だけ・行の順・印の場所・箱の1行・録らない所）");
  const rd = (...p: string[]) => readFileSync(join(__dirname, ...p), "utf8").replace(/\r\n/g, "\n");
  const SRC = { alt: rd("..", "llm-alt-provider.ts"), gr: rd("..", "..", "api", "generate-reply", "route.ts"), cas: rd("..", "..", "..", "scripts", "lib", "llm-cassette.ts"), sc: rd("..", "deepseek-scope.ts") };
  t("今の形は合っている", () => assert.equal(shapeWhy(SRC), null, String(shapeWhy(SRC))));
  t("自己点検: 悪い形を止める", () => {
    const bad = (k: keyof typeof SRC, from: string, to: string) => { assert.ok(SRC[k].includes(from), `変える所が無い: ${from.slice(0, 40)}`); return shapeWhy({ ...SRC, [k]: SRC[k].replace(from, to) }); };
    assert.match(String(bad("alt", "    const examScope = cfg.testMode ? examScreenScopeTarget(", "    const examScope = examScreenScopeTarget(")), /testMode の中で1回だけ/);
    assert.match(String(bad("alt", "      if (!examScope) return false;\n", "")), /相手の無い時に何もしない/);
    assert.match(String(bad("alt", `    if (postApplyHere && !piiPassToOpenAI("申込以降") && !examScreenPass("`, `    if (postApplyHere && !examScreenPass("`)), /申込以降の行/);
    assert.match(String(bad("alt", "&& !(gate === \"claude:blocked\" && examScreenPass(", "&& !(examScreenPass(")), /blocked の時だけ/);
    assert.match(String(bad("alt", "      const examOther = sens && cfg.testMode ? examScreenOtherOf(", "      const examOther = examScreenOtherOf(")), /網に当たった時/);
    assert.match(String(bad("alt", ": examOther?.target) ?? null : null;", ": null) ?? null : null;")), /examRoleOa/);
    assert.match(String(bad("alt", "\n        if (examOther) examPath.v = examOther.path;", "")), /新しい道の印を付けていない/);
    assert.match(String(bad("alt", "      if (examPath.v) examScreenRouteByRes.set(res, examPath.v);", "")), /答えの印を1か所/);
    assert.match(String(bad("gr", "if (!altPostApply) setDeepseekScope({ screeningOnlyBlocked: true });", "setDeepseekScope({ screeningOnlyBlocked: true });")), /申込以降でない時だけ/);
    assert.match(String(bad("gr", "    if (hit) {\n      deepseekBlocked = true;\n", "    if (hit) {\n      deepseekBlocked = true; // x\n")), /if \(hit\) の中/);
    assert.match(String(bad("sc", "screeningOnlyBlocked?: boolean;", "screeningOnlyBlocked?: true;")), /箱の型/);
    assert.match(String(bad("cas", "        if (noRec) return;\n", "")), /数えた後・録る前/);
    assert.match(String(bad("cas", "      const noRec = examScreenRouteOf(res);", "      const noRec = null;")), /新しい道の答えかを見ていない/);
  });

  console.log(`\n${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
