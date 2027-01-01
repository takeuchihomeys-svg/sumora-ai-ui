// 2026-12-31 作業員W2（台帳 #2097・書面 ②「回全体が OpenAI でない試験も変わらない」・統括役 12/30 23時台「この点も変わらない事を止める試験に入れてください」）:
//   回全体が OpenAI でない試験（ブレインだけ OpenAI・書き手は DeepSeek）の出口の包みと録音は今まで通り。止める事:
//   ① 網の4つの名札・箱の印（screeningOnlyBlocked）の番（書き手・ブレイン・ほか）は今まで通り止める（OpenAI にも DeepSeek にも出さない）
//   ② 今までの道（ブレインの網＝試験のブレイン）は今まで通り OpenAI・答えに新しい道の印は付かない＝今まで通り録る
//   ③ 網に当たらない番は DeepSeek・今まで通り録る／止めた番は録らない（今まで通り）
//   ④ 純関数: ブレインだけ・書き手だけ・DeepSeek だけ・テスト用の切り替えなし・本番の env では、回全体が OpenAI でなく (網)・(箱) の相手は null
// 実行: npx tsx app/lib/__tests__/llm-alt-provider-exam-screen-partial.test.ts（偽物の fetch・LLM も DB も使わない・作り文だけ）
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
  "EXAM_OPENAI_SPARE", "EXAM_OPENAI_SPARE_MAX_CALLS", "EXAM_OPENAI_SPARE_PROBLEMS", "EXAM_OPENAI_SPARE_NOW", "EXAM_CONDUCTOR_PROVIDER", "EXAM_BRAIN_MODEL", "EXAM_WRITER_MODEL", "EXAM_WRITER_PROVIDER",
  "LLM_BUDGET_ROLE_MODELS", "LLM_BUDGET_EXTRA", "BRAIN_OPENAI_MODEL", "SCREENING_PII_CLAUDE", "LLM_ALT_PII_GATE", "OPENAI_PROFILE_WRITER", "EXAM_CASSETTE_NEAR_INDEX", "DEEPSEEK_MODEL", "LLM_ALT_DEEPSEEK_KEY"]) delete _env[k];
process.env.EXAM_BRAIN_PROVIDER = "openai"; // ブレインだけ OpenAI（書き手は DeepSeek）＝回全体が OpenAI でない
process.env.OPENAI_API_KEY = "dummy";
process.env.DEEPSEEK_API_KEY = "dummy";
process.env.LLM_USAGE_RECORD = "off";

const HAIKU = "claude-haiku-4-5", SONNET = "claude-sonnet-5", SONNET55 = "claude-sonnet-5-5";
const SENS = "【お客様の今の番】\n夜の仕事をしているので審査が心配です";
const PLAIN = "【お客様の今の番】\n梅田まで30分以内で探しています";
const YUMA2 = "d040f80a-4fae-4fd0-abca-66eb2630906f";
const ANTH = "https://api.anthropic.com/v1/messages";

const calls = { openai: 0, deepseek: 0, anthropic: 0 };
const dsBodies: string[] = [];
let seq = 0;
const okJson = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
// 2027-01-02 作業員W1（#2193 案1 の後の直し）: OpenAI の答えを読める JSON の作り文にする。案1（449c199d1）から録音は読めない答えを
//   戦略の層の1番目の鍵（layer1）に残さない＝前の作り文（JSON でない字）では brain_full の layer1 が書かれず「録音」の試験が 1 ng のままだった。
//   この試験が見たいのは「網に当たらない番は今まで通り録る（layer1 も）」なので、答えを読める形にして layer1 の書きも見続ける
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const body = String(init?.body ?? "");
  if (url.includes("api.openai.com")) { calls.openai++; seq++; let m = ""; try { m = String((JSON.parse(body) as { model?: string }).model); } catch { /* */ } return okJson({ id: `oa-${seq}`, model: m, choices: [{ message: { content: JSON.stringify({ 作り文: `答え OA${seq}` }) }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.deepseek.com")) { calls.deepseek++; seq++; dsBodies.push(body); return okJson({ id: `ds-${seq}`, model: "deepseek-v4-pro", choices: [{ message: { content: `作り文の答え DS${seq}` }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.anthropic.com")) { calls.anthropic++; return okJson({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 1 } }); }
  return okJson([]);
}) as typeof fetch;
const reset = () => { calls.openai = 0; calls.deepseek = 0; calls.anthropic = 0; };

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e instanceof Error ? e.message : String(e)}`); } }
async function ta(name: string, fn: () => Promise<void>) { try { await fn(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e instanceof Error ? e.message : String(e)}`); } }

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type Opt = { model?: string; post?: boolean; scope?: { mark: CutoffMark | null; screeningOnlyBlocked?: boolean } };

async function main() {
  const alt = await import("../llm-alt-provider");
  const recorder = await import("../llm-usage-recorder");
  const sc = await import("../deepseek-scope");
  const cas = await import("../../../scripts/lib/llm-cassette");

  console.log("④ 純関数: 回全体が OpenAI でない設定では (網)・(箱) の相手は null");
  t("ブレインだけ・書き手だけ・DeepSeek だけ・切り替えなし・本番の env", () => {
    const base = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example.test", OPENAI_API_KEY: "k", DEEPSEEK_API_KEY: "k", LLM_ALT_PROVIDER: "deepseek" };
    const envs: Array<[string, Record<string, string>]> = [
      ["ブレインだけ", { ...base, LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai" }],
      ["書き手だけ", { ...base, LLM_TEST_MODE: "deepseek-all", EXAM_WRITER_PROVIDER: "openai" }],
      ["書き手が Claude の確かめ", { ...base, LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "claude" }],
      ["DeepSeek だけ", { ...base, LLM_TEST_MODE: "deepseek-all" }],
      ["テスト用の切り替えなし", { ...base, EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" }],
      ["本番の env（Vercel）", { ...base, LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai", VERCEL: "1", VERCEL_ENV: "production" }],
      ["OpenAI の鍵が無い", { ...base, OPENAI_API_KEY: "", LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" }],
    ];
    for (const [name, env] of envs) {
      // 設定が無い（null）＝包みが入らない＝今まで通り。欄の無い形で同じ関数に通す
      const cfg = alt.readAltConfig(env) ?? { testMode: null, examBrain: null, examWriter: null };
      assert.equal(alt.examAllOpenai(cfg), false, name);
      assert.equal(alt.examScreenNetTarget(cfg, "aix_desk_consult", HAIKU, env), null, name);
      assert.equal(alt.examScreenScopeTarget(cfg, "reply_generate", { screeningOnlyBlocked: true }, SONNET, env), null, name);
      assert.equal(alt.examScreenScopeTarget(cfg, "final_check_rule_check", { screeningOnlyBlocked: true }, SONNET, env), null, name);
    }
    // 対照: 両方 OpenAI の試験だけ true（同じ関数で読む）
    const both = { ...base, LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" };
    assert.equal(alt.examAllOpenai(alt.readAltConfig(both)!), true, "対照: 両方 OpenAI の試験");
  });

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

  console.log("① 網の4つの名札・箱の印の番は今まで通り止める");
  await ta("網の4つの名札（審査の事情の文）は止める", async () => {
    reset();
    const rows: Array<[string, string]> = [["aix_desk_consult", HAIKU], ["aix_desk_command", HAIKU], ["final_check_anomaly_scan", HAIKU], ["final_check_revision", SONNET55]];
    for (const [n, cm] of rows) assert.equal(await blocked(send(n, SENS, { model: cm })), true, n);
    assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  });
  await ta("箱の印の番（書き手の申込以降の印・ブレイン・ほか）は止める", async () => {
    reset();
    assert.equal(await blocked(send("reply_generate", SENS, { post: true, scope: BLK })), true, "書き手");
    assert.equal(await blocked(send("reply_generate", PLAIN, { post: true, scope: BLK })), true, "書き手（網に当たらない文）");
    assert.equal(await blocked(send("brain_fresh", PLAIN, { scope: BLK })), true, "ブレイン");
    assert.equal(await blocked(send("final_check_rule_check", PLAIN, { scope: BLK })), true, "ほか");
    assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 });
  });

  console.log("② ③ 今までの道・網に当たらない番は今まで通り");
  await ta("ブレインの網は試験のブレイン（OpenAI）・印なし／網に当たらない番は DeepSeek・印なし", async () => {
    reset();
    const b = await send("brain_full", SENS);
    assert.equal(b.status, 200);
    assert.equal(alt.examScreenRouteOf(b), null, "今までの道＝印なし（今まで通り録る）");
    const p1 = await send("aix_desk_consult", PLAIN, { model: HAIKU });
    const p2 = await send("reply_generate", PLAIN);
    assert.deepEqual([alt.examScreenRouteOf(p1), alt.examScreenRouteOf(p2)], [null, null]);
    assert.deepEqual(calls, { openai: 1, deepseek: 2, anthropic: 0 });
  });
  t("DeepSeek には審査の事情を一度も出していない", () => assert.ok(dsBodies.length > 0 && dsBodies.every((x) => !x.includes("夜の仕事")), String(dsBodies.length)));

  await ta("録音: 今までの道と網に当たらない番は今まで通り録る・止めた番は録らない", async () => {
    const dir = mkdtempSync(join(tmpdir(), "exam-screen-partial-cas-"));
    const st: CassetteStats = { mode: "replay" as CassetteMode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] };
    const env = { LLM_TEST_MODE: "deepseek-all", EXAM_BRAIN_PROVIDER: "openai" };
    cas.setCassetteTag({ problem: "q2097p", rep: "1" });
    const cf = cas.makeCassetteFetch(wrapped, { mode: "replay", dir, stats: st, env, log: () => {}, envFp: "", transportFp: "" });
    reset();
    for (const r of [await send("brain_full", SENS, {}, cf), await send("aix_desk_consult", PLAIN, { model: HAIKU }, cf)]) await r.text();
    assert.equal(await blocked(send("aix_desk_consult", SENS, { model: HAIKU }, cf)), true, "網の名札は止める");
    assert.equal(await blocked(send("reply_generate", SENS, { post: true, scope: BLK }, cf)), true, "箱の印の番は止める");
    await cas.flushCassette();
    const acts: string[] = [];
    for (const sub of readdirSync(dir)) {
      if (sub.startsWith("_") || !statSync(join(dir, sub)).isDirectory()) continue;
      for (const f of readdirSync(join(dir, sub))) if (f.endsWith(".json")) acts.push(String((JSON.parse(readFileSync(join(dir, sub, f), "utf8")) as { action: string | null }).action));
    }
    // brain_full は戦略の層の1番目の鍵（layer1KeyOf）にも書く＝今まで通り（11/30 の形・スイッチによらず録る側は書く）
    assert.deepEqual(acts.sort(), ["aix_desk_consult", "brain_full", "brain_full"], `録るのは今まで通り: ${JSON.stringify(acts)}`);
    assert.deepEqual(cas.cassetteCallsOf("q2097p", "1").map((c) => `${c.src}:${c.noRec ?? ""}`), ["record:", "record:"], "録っていない印（noRec）は付かない");
    rmSync(dir, { recursive: true, force: true });
  });

  console.log(`\n${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
