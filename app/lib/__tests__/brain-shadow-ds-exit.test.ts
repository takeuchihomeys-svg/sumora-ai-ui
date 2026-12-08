// app/lib/__tests__/brain-shadow-ds-exit.test.ts — 影の比べの DeepSeek の流れの出口（llm-alt-provider を実際に入れて通す・2026-12-06 作業員A）
//   実行: npx tsx app/lib/__tests__/brain-shadow-ds-exit.test.ts（--env-file を付けない＝fetch は全部差し替え・DeepSeek も Claude も呼ばない）
//   確かめる事: ①影の DeepSeek の流れでは、LLM_ALT_ACTIONS に無いブレインの名札も DeepSeek に回り Claude には1回も行かない
//              ②DeepSeek に届く本文は伏せてある（携帯・メール・当事者の名前）③個人の値が伏せきれない・審査の事情は送らず例外（Claude にも行かない）
//              ④DeepSeek の失敗は Claude に戻さず例外 ⑤費用は名札＋":bshadow" で数える ⑥影の外は今まで通り Claude
import * as alt from "../llm-alt-provider";
import { runWithSwitchStage, brainShadowDeepseekNow, type SwitchStageCtx } from "../switch-stage";

let passed = 0, failed = 0;
async function it(name: string, fn: () => void | Promise<void>) {
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function ok(cond: unknown, msg: string) { if (!cond) throw new Error(msg); }

let dsFail = false;
const calls = { deepseek: 0, anthropic: 0 };
let lastDsBody = "";
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  if (url.includes("api.deepseek.com")) {
    calls.deepseek++; lastDsBody = String(init?.body ?? "");
    if (dsFail) return new Response("bad request", { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: "{\"reply_mode\":\"aix\"}" }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 100, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 1000 } }), { status: 200 });
  }
  if (!url.includes("api.anthropic.com")) return new Response("{}", { status: 200 });
  calls.anthropic++;
  return new Response(JSON.stringify({ content: [{ type: "text", text: "Claude" }], usage: { input_tokens: 10, output_tokens: 1 } }), { status: 200 });
}) as typeof fetch;
const reset = () => { calls.deepseek = 0; calls.anthropic = 0; lastDsBody = ""; dsFail = false; };
const send = (user: string, action = "brain_full") => globalThis.fetch("https://api.anthropic.com/v1/messages", {
  method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": action, "x-sumora-llm-conversation": "c-shadow-1" },
  body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 500, system: "あなたはブレインです。", messages: [{ role: "user", content: user }] }),
});
const ctx = (): SwitchStageCtx => ({ conversationId: "c-shadow-1", overrides: [], loadedAt: 0, fellBack: false, shadow: { readOnly: true, preflight: false, provider: "deepseek", names: ["まりりん"] } } as unknown as SwitchStageCtx);

async function main() {
  setTimeout(() => { console.log("✗ 全体の時間切れ"); process.exit(1); }, 60_000);
  globalThis.fetch = stub;
  process.env.DEEPSEEK_API_KEY = "dummy"; // 影の宛先は本番と同じく process.env の鍵を読む
  // 本番と同じ形: 主の相手は DeepSeek・回すのは書き手だけ（ブレインは書いていない）
  alt.installAltProvider({ LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate", DEEPSEEK_API_KEY: "dummy", LLM_ALT_FALLBACK: "on" });
  ok(alt.altProviderInstalledAnywhere(), "包みの印");

  await it("① 影の外: ブレインは今まで通り Claude", async () => {
    reset(); await (await send("[お客様] 梅田で探しています")).text();
    ok(calls.anthropic === 1 && calls.deepseek === 0, JSON.stringify(calls));
  });
  await it("①② 影の DeepSeek の流れ: ブレインも DeepSeek・Claude 0・本文は伏せてある・費用を数える", async () => {
    reset();
    const c = ctx();
    const note = await runWithSwitchStage(c, async () => {
      const r = await send("[お客様] まりりんです。携帯 090-1234-5678・メール test.user@example.com です。梅田の1Kで");
      await r.text();
      return brainShadowDeepseekNow();
    });
    ok(calls.deepseek === 1 && calls.anthropic === 0, JSON.stringify(calls));
    ok(!/090-1234-5678|test\.user@example\.com|まりりん/.test(lastDsBody), lastDsBody.slice(0, 300));
    ok(note && note.routed === 1 && note.usd > 0 && note.stops.length === 0, JSON.stringify(note));
  });
  await it("③ 審査の事情は送らない（例外・Claude にも行かない）", async () => {
    reset();
    let threw = "";
    await runWithSwitchStage(ctx(), async () => { try { await send("[お客様] 過去に家賃の滞納があります"); } catch (e) { threw = String(e); } });
    ok(/pii_stop/.test(threw) && calls.deepseek === 0 && calls.anthropic === 0, `${threw} ${JSON.stringify(calls)}`);
  });
  await it("④ DeepSeek の失敗は Claude に戻さない", async () => {
    reset(); dsFail = true;
    let threw = "";
    await runWithSwitchStage(ctx(), async () => { try { await (await send("[お客様] 梅田で")).text(); } catch (e) { threw = String(e); } });
    ok(threw.includes("Claude には戻さない") && calls.anthropic === 0, `${threw} ${JSON.stringify(calls)}`);
  });
  await it("⑤ 名札は元の名札＋:bshadow", () => ok(alt.BRAIN_SHADOW_ACTION_SUFFIX === ":bshadow", "suffix"));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();
