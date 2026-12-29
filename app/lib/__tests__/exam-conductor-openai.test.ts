// 実行: npx tsx app/lib/__tests__/exam-conductor-openai.test.ts（偽物の fetch・LLM も DB も使わない）
// 2026-12-29 作業員W1（台帳 #2064・統括役の許し 12/29「EXAM_CONDUCTOR_PROVIDER=openai（試験だけ・EXAM_BRAIN_PROVIDER と同じ形）は作ってよい」）:
//   試験だけ、入口の係（conductor_intake）を本番と同じ OpenAI のモデル（本番の係の表 conductor）へ回す切り替え。既定 off（名指しした脚だけ）。
//   止める事:
//   ① on の時だけ入口の名札が OpenAI（本番の係のモデル）・DeepSeek には0回
//   ② off（無い・off・空）の時は送り先が今まで通り（DeepSeek）
//   ③ 審査の事情の網が今のまま先に効く: 網に当たった入口の読みは LLM_TEST_ALLOW_INTAKE_OPENAI の道だけ（無ければ止める）・DeepSeek には出さない
//   ④ 本番（Vercel・NODE_ENV=production）・鍵なしでは効かない
//   ⑤ ほかの係（ブレイン・書き手）の送り先は変わらない
//   off の時の網の振る舞いは app/lib/__tests__/exam-intake-openai.test.ts（同じ期待）が止める＝ここでは on の時に同じ期待を当てる
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy";
process.env.LLM_TEST_MODE = "deepseek-all";
const _env = process.env as Record<string, string | undefined>;
for (const k of ["VERCEL", "VERCEL_ENV", "VERCEL_URL", "NODE_ENV", "AWS_LAMBDA_FUNCTION_NAME", "LLM_TEST_ALLOW_INTAKE_OPENAI", "EXAM_BRAIN_PROVIDER", "EXAM_WRITER_PROVIDER",
  "EXAM_CONDUCTOR_PROVIDER", "EXAM_CONDUCTOR_MODEL", "LLM_BUDGET_ROLE_MODELS", "EXAM_OPENAI_SPARE", "EXAM_OPENAI_SPARE_NOW", "LLM_TEST_DS_MODEL_BY_ACTION"]) delete _env[k];
process.env.OPENAI_API_KEY = "dummy";
process.env.DEEPSEEK_API_KEY = "dummy";

const calls = { openai: 0, deepseek: 0, anthropic: 0 };
const models: string[] = [];
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const okJson = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  if (url.includes("api.openai.com")) { calls.openai++; try { models.push(String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model)); } catch { /* */ } return okJson({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.deepseek.com")) { calls.deepseek++; try { models.push(String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model)); } catch { /* */ } return okJson({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.anthropic.com")) { calls.anthropic++; return okJson({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 1 } }); }
  return okJson([]);
}) as typeof fetch;
const reset = () => { calls.openai = 0; calls.deepseek = 0; calls.anthropic = 0; models.length = 0; };
/** console.log の行を拾う（網の印 llm-test:intake-screening を見る・会話の id は外に出さない） */
const captureLogs = () => {
  const lines: string[] = [];
  const orig = console.log;
  console.log = (...a: unknown[]) => { lines.push(a.map((x) => String(x)).join(" ")); };
  return { lines, stop: () => { console.log = orig; } };
};

async function main() {
  const alt = await import("../llm-alt-provider");
  const recorder = await import("../llm-usage-recorder");
  const { BUDGET_ROLE_TABLE } = await import("../llm-budget-route");
  const TABLE = BUDGET_ROLE_TABLE.conductor.model;
  let n = 0;
  const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };

  t("名札: 本番の予算の振り分けで係 conductor の名札だけ（Claude に固定した *_claude・ほかの係は外す）", () => {
    assert.equal(alt.isExamConductorRouteName("conductor_intake"), true);
    assert.equal(alt.isExamConductorRouteName("conductor_intake_claude"), false);
    assert.equal(alt.isExamConductorRouteName("brain_fresh"), false);
    assert.equal(alt.isExamConductorRouteName("reply_generate"), false);
    assert.equal(alt.isExamConductorRouteName(""), false);
    assert.equal(alt.isExamConductorRouteName(null), false);
  });

  const LOCAL = { OPENAI_API_KEY: "sk-test", EXAM_CONDUCTOR_PROVIDER: "openai" };
  t("相手: 手元で on・鍵がある時だけ。モデルは EXAM_CONDUCTOR_MODEL → 係の表（LLM_BUDGET_ROLE_MODELS）→ BUDGET_ROLE_TABLE.conductor", () => {
    const x = alt.examConductorTarget(LOCAL);
    assert.equal(x?.provider, "openai");
    assert.equal(x?.endpoint, alt.OPENAI_CHAT_ENDPOINT);
    assert.equal(x?.model, TABLE);
    assert.equal(alt.examConductorModelOf({}), TABLE);
    assert.equal(alt.examConductorTarget({ ...LOCAL, EXAM_CONDUCTOR_MODEL: " gpt-6-luna " })?.model, "gpt-6-luna");
    assert.equal(alt.examConductorTarget({ ...LOCAL, LLM_BUDGET_ROLE_MODELS: "conductor=gpt-6.2-sol" })?.model, "gpt-6.2-sol");
    assert.equal(alt.examConductorTarget({ ...LOCAL, LLM_BUDGET_ROLE_MODELS: "conductor=gpt-6.2-sol", EXAM_CONDUCTOR_MODEL: "gpt-6-luna" })?.model, "gpt-6-luna");
    assert.equal(alt.examConductorTarget({ ...LOCAL, EXAM_CONDUCTOR_PROVIDER: " OpenAI " })?.provider, "openai");
    const bads: Array<Record<string, string>> = [{ ...LOCAL, VERCEL: "1" }, { ...LOCAL, VERCEL_ENV: "production" }, { ...LOCAL, NODE_ENV: "production" },
      { EXAM_CONDUCTOR_PROVIDER: "openai" }, { OPENAI_API_KEY: "sk-test" }, { ...LOCAL, EXAM_CONDUCTOR_PROVIDER: "off" }, { ...LOCAL, EXAM_CONDUCTOR_PROVIDER: "deepseek" }, { ...LOCAL, EXAM_CONDUCTOR_PROVIDER: "" }];
    for (const b of bads) assert.equal(alt.examConductorTarget(b), null, JSON.stringify(Object.keys(b)));
  });

  const BASE = { LLM_ALT_PROVIDER: "deepseek", DEEPSEEK_API_KEY: "dummy", OPENAI_API_KEY: "dummy", LLM_TEST_MODE: "deepseek-all" };
  t("送り先（純関数）: on は入口だけ OpenAI・off は今まで通り DeepSeek・ブレインと書き手は変わらない・本番では効かない", () => {
    // 名前ごとの振り分け（LLM_ALT_ROUTES）があっても、入口の相手は振り分けを持たない（ブレイン・書き手と同じ routes: new Map()）
    const on = alt.readAltConfig({ ...BASE, EXAM_CONDUCTOR_PROVIDER: "openai", LLM_ALT_ROUTES: "classify_condition=deepseek" });
    assert.ok(on, "設定が読める");
    assert.equal(on!.routes.size, 1, "振り分けが1つある（試験の前提）");
    assert.equal(on!.examConductor?.model, TABLE);
    const tOn = alt.targetConfigFor(on!, "conductor_intake");
    assert.deepEqual([tOn.provider, tOn.model, tOn.endpoint, tOn.routes.size], ["openai", TABLE, alt.OPENAI_CHAT_ENDPOINT, 0]);
    assert.equal(alt.shouldRouteAlt(on, "conductor_intake"), true);
    // 名指しの相手は試験の全部回し（routedByTestMode）に頼らずに回す（ブレイン・書き手の行と同じ）
    assert.equal(alt.shouldRouteAlt({ ...on!, testMode: null }, "conductor_intake"), true);
    assert.equal(alt.targetConfigFor(on!, "brain_full").provider, "deepseek");
    assert.equal(alt.targetConfigFor(on!, "reply_generate").provider, "deepseek");
    const off0 = alt.readAltConfig(BASE)!;
    const pick = (c: ReturnType<typeof alt.targetConfigFor>) => ({ provider: c.provider, model: c.model, endpoint: c.endpoint });
    for (const v of [undefined, "off", "", "deepseek", "on"]) {
      const off = alt.readAltConfig(v === undefined ? BASE : { ...BASE, EXAM_CONDUCTOR_PROVIDER: v })!;
      assert.equal("examConductor" in off, false, `off=${v}`);
      assert.deepEqual(pick(alt.targetConfigFor(off, "conductor_intake")), pick(alt.targetConfigFor(off0, "conductor_intake")), `off=${v}`);
      assert.equal(alt.targetConfigFor(off, "conductor_intake").provider, "deepseek");
    }
    // 本番（Vercel）: テスト用の切り替えが効かない＝入口の相手も無い
    const prod = alt.readAltConfig({ ...BASE, EXAM_CONDUCTOR_PROVIDER: "openai", VERCEL: "1" });
    assert.equal(prod?.examConductor, undefined);
  });

  t("形の自己点検: 審査の事情の網（examRoleOa）に入口の係を足していない・網は送り先を決めるより先・送り先の行はブレイン・書き手の行の後", () => {
    const src = readFileSync("app/lib/llm-alt-provider.ts", "utf8");
    const roleLine = src.split(/\r?\n/).find((l) => l.includes("const examRoleOa ="));
    assert.ok(roleLine, "網の行がある");
    assert.ok(!roleLine!.includes("examConductor") && !roleLine!.includes("isExamConductorRouteName"), "網の examRoleOa は今のまま（ブレインと書き手だけ）");
    const iNet = src.indexOf("const examRoleOa ="), iTarget = src.indexOf("const target = budgetTarget ?? targetConfigFor(cfg, routeName);");
    assert.ok(iNet > 0 && iTarget > iNet, "網が送り先を決めるより先");
    const at = src.indexOf("export function targetConfigFor(");
    const body = src.slice(at, src.indexOf("\n}", at));
    const iW = body.indexOf("cfg.examWriter && isWriterRouteName"), iC = body.indexOf("cfg.examConductor && isExamConductorRouteName"), iB = body.indexOf("const base0 =");
    assert.ok(iW > 0 && iC > iW && iB > iC, "送り先の行の順");
  });

  // 包みを通す（on で入れる・入れ直しは効かないので on の1回だけ）
  globalThis.fetch = stub;
  assert.ok(alt.installAltProvider({ ...process.env, LLM_ALT_PROVIDER: "deepseek", LLM_USAGE_RECORD: "off", EXAM_CONDUCTOR_PROVIDER: "openai" } as Record<string, string>), "試験の包みが入る");
  const YUMA2 = "d040f80a-4fae-4fd0-abca-66eb2630906f";
  const send = (action: string, text: string) => globalThis.fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "content-type": "application/json", [recorder.LLM_ACTION_HEADER]: action, [recorder.LLM_CONVERSATION_HEADER]: YUMA2 },
    body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 50, system: "テスト", messages: [{ role: "user", content: text }] }),
  });
  const SENS = "【お客様の今の番】\n夜の仕事をしているので審査が心配です";
  const PLAIN = "【お客様の今の番】\n梅田まで30分以内で探しています";
  const blocked = async (p: Promise<Response>) => { try { await p; return false; } catch (e) { return e instanceof Error && /LLM_TEST_MODE=deepseek-all/.test(e.message); } };

  // ① 網に当たらない入口の読み: OpenAI（本番の係のモデル）・DeepSeek 0回・網の道は通らない
  reset();
  {
    const cap = captureLogs();
    const r = await send("conductor_intake", PLAIN);
    cap.stop();
    assert.equal(r.status, 200);
    assert.deepEqual(calls, { openai: 1, deepseek: 0, anthropic: 0 }, "OpenAI に1回・DeepSeek に出さない");
    assert.equal(models[0], TABLE, "本番の統括の係と同じモデル");
    assert.ok(!cap.lines.some((l) => l.includes("llm-test:intake-screening") || l.includes("llm-test:spare")), "網・余りの道ではなく入口の相手で回った");
    n++; console.log("ok on: 網に当たらない入口の読みは OpenAI（本番の係のモデル）・DeepSeek 0回");
  }

  // ③ 網に当たる入口の読み（LLM_TEST_ALLOW_INTAKE_OPENAI なし）: 今まで通り止める（新しい相手で網を越えない・DeepSeek にも OpenAI にも出さない）
  delete process.env.LLM_TEST_ALLOW_INTAKE_OPENAI;
  reset();
  assert.equal(await blocked(send("conductor_intake", SENS)), true, "on でも網に当たる番は止める");
  assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  n++; console.log("ok on: 網に当たる入口の読みは今まで通り止める（許しなし）");

  // ③ 網に当たる入口の読み（LLM_TEST_ALLOW_INTAKE_OPENAI=on）: 網の道（llm-test:intake-screening）で OpenAI・DeepSeek 0回
  process.env.LLM_TEST_ALLOW_INTAKE_OPENAI = "on";
  reset();
  {
    const cap = captureLogs();
    const r = await send("conductor_intake", SENS);
    cap.stop();
    assert.equal(r.status, 200);
    assert.deepEqual(calls, { openai: 1, deepseek: 0, anthropic: 0 }, "OpenAI に1回・DeepSeek に出さない");
    assert.equal(models[0], TABLE);
    assert.ok(cap.lines.some((l) => l.includes("llm-test:intake-screening") && l.includes("\"to\":\"openai\"")), "網の道で回った（網が先に効く）");
    n++; console.log("ok on: 網に当たる入口の読みは網の道（許しの時だけ OpenAI）");
  }
  delete process.env.LLM_TEST_ALLOW_INTAKE_OPENAI;

  // ⑤ ほかの係は変わらない: ブレインは DeepSeek・網に当たるブレインは止める
  reset();
  await send("brain_full", PLAIN);
  assert.deepEqual(calls, { openai: 0, deepseek: 1, anthropic: 0 }, "ブレインは DeepSeek のまま");
  reset();
  assert.equal(await blocked(send("brain_full", SENS)), true, "網に当たるブレインは止める（今まで通り）");
  assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  n++; console.log("ok on: ブレインの送り先は変わらない");

  console.log(`exam-conductor-openai: ${n} ok`);
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
