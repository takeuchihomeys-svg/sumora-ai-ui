// 2026-12-31 作業員W2（台帳 #2097・統括役 12/30 23時台「本番は1字も変わりません」「generate-reply は1行だけ・箱に置くだけで、本番では誰も読みません」）:
//   本番の出口の包み（テスト用の切り替えなし）は、箱の印（screeningOnlyBlocked）があっても無くても同じ所へ回す。止める事:
//   ① 申込以降の印・時刻の線 blocked・網に当たる番は、印の有無によらず今まで通り Claude（OpenAI にも DeepSeek にも出さない）
//   ② 網に当たらない番は、印の有無によらず今まで通り DeepSeek
//   ③ 答えに新しい道の印（examScreenRouteOf）は付かない／試験の切り替え（EXAM_BRAIN_PROVIDER・EXAM_WRITER_PROVIDER）が env にあっても本番では効かない
// 実行: npx tsx app/lib/__tests__/llm-alt-provider-exam-screen-prod.test.ts（偽物の fetch・LLM も DB も使わない・作り文だけ）
import assert from "node:assert/strict";
import type { CutoffMark } from "../post-apply";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy";
const _env = process.env as Record<string, string | undefined>;
for (const k of ["LLM_TEST_MODE", "LLM_TEST_FINAL_CLAUDE", "LLM_TEST_ALLOW_CLAUDE", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "NODE_ENV", "SCREENING_PII_CLAUDE", "LLM_ALT_PII_GATE", "LLM_ALT_ROUTES",
  "LLM_BUDGET_ROLE_MODELS", "BRAIN_OPENAI_MODEL", "PROVIDER_SHADOW", "DEEPSEEK_MODEL", "LLM_ALT_DEEPSEEK_KEY", "LLM_ALT_AUTO_SEND"]) delete _env[k];
process.env.LLM_BUDGET_ROUTE = "off"; // 予算の振り分け（DB を読む）は通さない＝出口の歯止めだけを比べる
process.env.EXAM_BRAIN_PROVIDER = "openai"; // 本番では効かない事も一緒に確かめる
process.env.EXAM_WRITER_PROVIDER = "openai";
process.env.OPENAI_API_KEY = "dummy";
process.env.DEEPSEEK_API_KEY = "dummy";
process.env.LLM_USAGE_RECORD = "off";

const HAIKU = "claude-haiku-4-5", SONNET = "claude-sonnet-5";
const SENS = "【お客様の今の番】\n夜の仕事をしているので審査が心配です";
const PLAIN = "【お客様の今の番】\n梅田まで30分以内で探しています";
const CONV = "0b6b2c1e-7d0f-4f7e-9a51-2b2f6c3d4e5f"; // 作り文の会話 id（本番の会話ではない）
const ANTH = "https://api.anthropic.com/v1/messages";

const calls = { openai: 0, deepseek: 0, anthropic: 0 };
const okJson = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
const stub = (async (input: RequestInfo | URL): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  if (url.includes("api.openai.com")) { calls.openai++; return okJson({ model: "gpt-6-luna", choices: [{ message: { content: "作り文" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.deepseek.com")) { calls.deepseek++; return okJson({ model: "deepseek-v4-pro", choices: [{ message: { content: "作り文" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.anthropic.com")) { calls.anthropic++; return okJson({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 1 } }); }
  return okJson([]);
}) as typeof fetch;

let pass = 0, fail = 0;
async function ta(name: string, fn: () => Promise<void>) { try { await fn(); pass++; } catch (e) { fail++; console.error(`✗ ${name}\n   ${e instanceof Error ? e.message : String(e)}`); } }

type Opt = { model?: string; post?: boolean; scope: { mark: CutoffMark | null; screeningOnlyBlocked?: boolean } };

async function main() {
  const alt = await import("../llm-alt-provider");
  const recorder = await import("../llm-usage-recorder");
  const sc = await import("../deepseek-scope");
  globalThis.fetch = stub;
  assert.ok(alt.installAltProvider({ ...process.env, LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "final_check_rule_check,reply_generate", LLM_USAGE_RECORD: "off" } as Record<string, string>), "本番の包みが入る");
  const cfg = alt.readAltConfig({ ...process.env, LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "final_check_rule_check,reply_generate" } as Record<string, string>);
  assert.ok(cfg && cfg.testMode === null && !cfg.examBrain && !cfg.examWriter, "本番の設定: テスト用の切り替えも試験の相手も無い");
  const send = (action: string, text: string, o: Opt): Promise<Response> => sc.runInDeepseekScope(() => {
    sc.setDeepseekScope({ conversationId: CONV, ...o.scope });
    return globalThis.fetch(ANTH, {
      method: "POST",
      headers: { "content-type": "application/json", [recorder.LLM_ACTION_HEADER]: action, [recorder.LLM_CONVERSATION_HEADER]: CONV, ...(o.post ? { [recorder.LLM_POST_APPLY_HEADER]: "1" } : {}) },
      body: JSON.stringify({ model: o.model ?? SONNET, max_tokens: 50, system: "本番の作り文", messages: [{ role: "user", content: text }] }),
    });
  });
  /** 同じ呼び出しを、箱の印あり・なしで1回ずつ。どこへ行ったか（Claude／DeepSeek／OpenAI）と印 */
  const pair = async (action: string, text: string, o: Opt) => {
    const where = async (withMark: boolean) => {
      const before = { ...calls };
      const r = await send(action, text, { ...o, scope: { ...o.scope, ...(withMark ? { screeningOnlyBlocked: true } : {}) } });
      await r.text();
      const to = calls.anthropic > before.anthropic ? "claude" : calls.deepseek > before.deepseek ? "deepseek" : calls.openai > before.openai ? "openai" : "none";
      return `${r.status}:${to}:${alt.examScreenRouteOf(r) ?? "-"}`;
    };
    return [await where(true), await where(false)];
  };

  console.log("① ② 箱の印があっても無くても同じ所へ（本番）");
  await ta("書き手の申込以降の印（blocked）→ 印の有無によらず Claude", async () => assert.deepEqual(await pair("reply_generate", SENS, { post: true, scope: { mark: { kind: "blocked" } } }), ["200:claude:-", "200:claude:-"]));
  await ta("時刻の線 blocked → 印の有無によらず Claude", async () => assert.deepEqual(await pair("final_check_rule_check", PLAIN, { scope: { mark: { kind: "blocked" } } }), ["200:claude:-", "200:claude:-"]));
  await ta("網に当たる AIX の相談（線 all）→ 印の有無によらず Claude", async () => assert.deepEqual(await pair("aix_desk_consult", SENS, { model: HAIKU, scope: { mark: { kind: "all" } } }), ["200:claude:-", "200:claude:-"]));
  await ta("網に当たる書き直し（線 all）→ 印の有無によらず Claude", async () => assert.deepEqual(await pair("final_check_revision", SENS, { scope: { mark: { kind: "all" } } }), ["200:claude:-", "200:claude:-"]));
  await ta("網に当たらない番（線 all）→ 印の有無によらず DeepSeek", async () => {
    assert.deepEqual(await pair("aix_desk_consult", PLAIN, { model: HAIKU, scope: { mark: { kind: "all" } } }), ["200:deepseek:-", "200:deepseek:-"]);
    assert.deepEqual(await pair("final_check_rule_check", PLAIN, { scope: { mark: { kind: "all" } } }), ["200:deepseek:-", "200:deepseek:-"]);
  });
  await ta("③ OpenAI には1回も出していない（試験の切り替えが env にあっても本番では効かない）", async () => assert.equal(calls.openai, 0));

  console.log(`\n${pass} ok / ${fail} ng`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
