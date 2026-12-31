// app/lib/__tests__/llm-test-allow-mark.test.ts — #1800: 偽の鍵の試験。deepseek-all の網・許しで通した Claude の行の印（env の :allow）・1つの数え方
// 実行: npx tsx app/lib/__tests__/llm-test-allow-mark.test.ts（自己完結・LLM も DB も使わない・作り物の値だけ。全 ok で exit 0）
//
// 2026-12-26 作業員W1（台帳 #1800）: 12/20 22:42 の llm_usage_logs 318844（brain_full・claude-sonnet-5）は、依頼の env の LLM_TEST_ALLOW_CLAUDE（brain_full）が
//   前（main）を作る子に渡り、許しどおり Claude に通った物。行の env は漏れと同じ local:deepseek-all で、test-llm-usage の ② は漏れと数え、
//   包みの終わりは許しが1つでもあると漏れを数えなかった＝許した物と漏れを行で見分けられなかった。
//   ここで止める: ①網は許しの無い名札を Claude に出さない（偽の鍵は送らない）②許した名札だけ本物の鍵に戻し、その行の env に :allow
//   ③最後の確かめ・本番・普段の手元には付けない ④数え（漏れ／許した／最後の確かめ）は1つの関数 ⑤悪い入力（他の env・止めた行・400 以上・壊れた値）は数えない
//   ⑥包みを通らない呼び出しは偽の鍵のまま（本物の鍵は包みの中だけ）⑦記録の包みは印を1か所（usageEnvAllowLabel）で付ける＝文字の ":allow" を書かない
import { readFileSync } from "node:fs";
import {
  TEST_ALLOW_ENV_SUFFIX, testClaudeAllowedBy, usageEnvAllowLabel, testClaudeKindOf, splitTestClaudeUsage, usageEnvLabel, LlmTestBlockedError,
} from "../llm-test-mode";
import { wrapFetchWithLlmUsageRecorder, TEST_API_KEY_SENTINEL, stashRealAnthropicKeyForTest, LLM_ACTION_HEADER, LLM_CONVERSATION_HEADER, type LlmUsageRow } from "../llm-usage-recorder";
import { YUMA_CONVERSATION_ID } from "../test-conversations";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const STRICT = { LLM_TEST_MODE: "deepseek-all", DEEPSEEK_API_KEY: "k" };
const FINAL = { LLM_TEST_FINAL_CLAUDE: "1" };
const PROD = { LLM_TEST_MODE: "deepseek-all", LLM_TEST_ALLOW_CLAUDE: "brain_full", VERCEL: "1", VERCEL_ENV: "production", NODE_ENV: "production" };
const FAKE_REAL = "sk-ant-unit-test-fake-0001"; // 作り物（本物の鍵ではない）

async function main() {
  console.log("── ① 許しの番か（testClaudeAllowedBy）・印（usageEnvAllowLabel）");
  {
    t("deepseek-all＋許しの名札 → 許しの番", testClaudeAllowedBy({ ...STRICT, LLM_TEST_ALLOW_CLAUDE: "brain_full" }, "brain_full"));
    t("許しの無い名札は許しの番でない", !testClaudeAllowedBy({ ...STRICT, LLM_TEST_ALLOW_CLAUDE: "brain_full" }, "brain_fresh"));
    t("許しが空なら無い", !testClaudeAllowedBy({ ...STRICT }, "brain_full"));
    t("* は受け付けない（全部を許さない）", !testClaudeAllowedBy({ ...STRICT, LLM_TEST_ALLOW_CLAUDE: "*" }, "brain_full"));
    t("最後の確かめは許しの番にしない（元から Claude）", !testClaudeAllowedBy({ ...FINAL, LLM_TEST_ALLOW_CLAUDE: "brain_full" }, "brain_full"));
    t("本番（Vercel）は必ず false", !testClaudeAllowedBy(PROD, "brain_full"));
    t("印: local:deepseek-all → local:deepseek-all:allow", usageEnvAllowLabel("local:deepseek-all") === "local:deepseek-all:allow" && TEST_ALLOW_ENV_SUFFIX === ":allow");
    t("印: 最後の確かめ・本番・普段の手元・null はそのまま", usageEnvAllowLabel("local:final-claude") === "local:final-claude" && usageEnvAllowLabel("production") === "production" && usageEnvAllowLabel("local") === "local" && usageEnvAllowLabel(null) === null);
    t("印は2回付かない", usageEnvAllowLabel("local:deepseek-all:allow") === "local:deepseek-all:allow");
    t("env 列の元の値は今まで通り（usageEnvLabel は変えない）", usageEnvLabel(STRICT) === "local:deepseek-all" && usageEnvLabel(PROD) === "production");
  }

  console.log("── ② 1つの数え方（testClaudeKindOf / splitTestClaudeUsage）");
  {
    const C = (env: string | null, status: number | null = 200, extra: Partial<{ model: string | null; error_type: string | null }> = {}) => ({ model: "claude-sonnet-5", status, env, error_type: null, ...extra });
    t("許した: …:deepseek-all:allow", testClaudeKindOf(C("local:deepseek-all:allow")) === "allowed");
    t("漏れ: …:deepseek-all（印なし）", testClaudeKindOf(C("local:deepseek-all")) === "leak");
    t("最後の確かめ: …:final-claude", testClaudeKindOf(C("local:final-claude")) === "final");
    t("通信の失敗（status 0・出口を越えた）も数える", testClaudeKindOf(C("local:deepseek-all", 0, { error_type: "fetch_error" })) === "leak");
    // 悪い入力
    t("止めた行（test_blocked）は数えない", testClaudeKindOf(C("local:deepseek-all", 0, { error_type: "test_blocked" })) === null);
    t("400 以上（偽の鍵の 401 等）は数えない", testClaudeKindOf(C("local:deepseek-all", 401)) === null);
    t("DeepSeek の行は数えない", testClaudeKindOf(C("local:deepseek-all", 200, { model: "deepseek-chat" })) === null);
    t("本番・普段の手元の行は数えない", testClaudeKindOf(C("production")) === null && testClaudeKindOf(C("local")) === null);
    t("env が空・model が空・status が壊れた値は数えない", testClaudeKindOf(C(null)) === null && testClaudeKindOf(C("local:deepseek-all", 200, { model: null })) === null && testClaudeKindOf(C("local:deepseek-all", Number.NaN)) === null);
    t("似た名前（…:deepseek-all:allowed 等）は許したにしない", testClaudeKindOf(C("local:deepseek-all:allowed")) === null);
    // 12/20 の型（作り物の値）: 印の無い前は漏れ、印のある後は許した
    const before = [C("local:deepseek-all"), C("local:deepseek-all", 200, { model: "gpt-6.1-terra" })];
    const after = [C("local:deepseek-all:allow"), C("local:deepseek-all", 200, { model: "gpt-6.1-terra" })];
    const b = splitTestClaudeUsage(before), a = splitTestClaudeUsage(after);
    t("12/20 の型: 印の無い行は漏れ1（旧の ② と同じ）", b.leak.length === 1 && b.allowed.length === 0);
    t("12/20 の型: 印のある行は許した1・漏れ0", a.leak.length === 0 && a.allowed.length === 1 && a.final.length === 0);
  }

  console.log("── ③ 記録の包み（偽の鍵）: 網・本物の鍵に戻すのは許しの名札だけ・行の印");
  {
    const saved = { ...process.env };
    const inserted: LlmUsageRow[] = [];
    const pending: Array<Promise<unknown>> = [];
    let sent: { key: string | null } | null = null;
    let throwNext = false;
    const fake = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent = { key: new Headers(init?.headers).get("x-api-key") };
      if (throwNext) { throwNext = false; throw new Error("network down"); }
      return new Response(JSON.stringify({ model: "claude-sonnet-5", usage: { input_tokens: 10, output_tokens: 2 } }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const mk = (env: string) => wrapFetchWithLlmUsageRecorder(fake, { insert: async (r) => { inserted.push(r); }, keepAlive: (p) => { pending.push(p); }, route: () => "script:unit-allow-mark", env, modelEnv: () => ({}) });
    const body = JSON.stringify({ model: "claude-sonnet-5", max_tokens: 10, system: "あなたはスモラAI。", messages: [{ role: "user", content: "x" }] });
    const call = (w: typeof fetch, action: string) => w("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-api-key": TEST_API_KEY_SENTINEL, [LLM_ACTION_HEADER]: action, [LLM_CONVERSATION_HEADER]: YUMA_CONVERSATION_ID }, body });
    const settle = async () => { await Promise.allSettled(pending.splice(0)); };
    try {
      delete process.env.LLM_TEST_FINAL_CLAUDE; delete process.env.LLM_TEST_ALLOW_CLAUDE; delete process.env.VERCEL; delete process.env.VERCEL_ENV; delete process.env.VERCEL_URL;
      Object.assign(process.env, STRICT);
      stashRealAnthropicKeyForTest(FAKE_REAL);
      const w = mk("local:deepseek-all");
      // (a) 許し無し: 出る前に止める
      let err: unknown = null;
      try { await call(w, "brain_full"); } catch (e) { err = e; }
      await settle();
      t("(a) 許し無しの brain_full は出る前に止める（偽の鍵も本物の鍵も送らない）", err instanceof LlmTestBlockedError && sent === null);
      t("(a) 止めた行は test_blocked・印なし（数えない）", inserted.length === 1 && inserted[0].error_type === "test_blocked" && inserted[0].env === "local:deepseek-all" && testClaudeKindOf(inserted[0]) === null);
      // (b) 許しあり: 本物（偽の本物）に戻して送り、行に :allow
      process.env.LLM_TEST_ALLOW_CLAUDE = "brain_full";
      inserted.length = 0; sent = null;
      await call(w, "brain_full"); await settle();
      t("(b) 許しの名札は送る・鍵は偽の値から戻した物", sent !== null && (sent as { key: string | null }).key === FAKE_REAL);
      t("(b) その行の env は local:deepseek-all:allow＝許した", inserted.length === 1 && inserted[0].env === "local:deepseek-all:allow" && inserted[0].status === 200 && testClaudeKindOf(inserted[0]) === "allowed", JSON.stringify(inserted.map((r) => r.env)));
      // (c) 許しがあっても別の名札は止める（許しが広がらない）
      inserted.length = 0; sent = null; err = null;
      try { await call(w, "brain_fresh"); } catch (e) { err = e; }
      await settle();
      t("(c) 許しの外の名札は止める（印なしの止めた行だけ）", err instanceof LlmTestBlockedError && sent === null && inserted.length === 1 && inserted[0].error_type === "test_blocked" && !String(inserted[0].env).endsWith(":allow"));
      // (d) 許しの名札で通信が落ちた行も :allow（status 0・出口を越えた物として数える）
      inserted.length = 0; throwNext = true; err = null;
      try { await call(w, "brain_full"); } catch (e) { err = e; }
      await settle();
      t("(d) 通信の失敗の行も許したの印（status 0・fetch_error）", !!err && inserted.length === 1 && inserted[0].status === 0 && inserted[0].error_type === "fetch_error" && inserted[0].env === "local:deepseek-all:allow");
      // (e) 最後の確かめ: 許しが env に残っていても印を付けない
      delete process.env.LLM_TEST_MODE; process.env.LLM_TEST_FINAL_CLAUDE = "1";
      inserted.length = 0; sent = null;
      await call(mk("local:final-claude"), "brain_full"); await settle();
      t("(e) 最後の確かめは送る・行は local:final-claude のまま", sent !== null && inserted.length === 1 && inserted[0].env === "local:final-claude" && testClaudeKindOf(inserted[0]) === "final");
      // (f) 本番の形（テストの印なし）: 何も変えない
      delete process.env.LLM_TEST_FINAL_CLAUDE; Object.assign(process.env, { VERCEL_ENV: "production" });
      process.env.LLM_TEST_MODE = "deepseek-all"; // 本番では効かない（isTestModeAllowed が false）
      inserted.length = 0; sent = null;
      await call(mk("production"), "brain_full"); await settle();
      t("(f) 本番: 網も印も無し（行は production のまま）", sent !== null && inserted.length === 1 && inserted[0].env === "production" && testClaudeKindOf(inserted[0]) === null);
      // (g) 包みを通らない呼び出し（包む前に作った SDK 等）は偽の鍵のまま＝本物の鍵は包みの中だけ
      sent = null;
      await fake("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": TEST_API_KEY_SENTINEL }, body });
      t("(g) 包みの外の呼び出しは偽の鍵のまま（本番の API なら 401 で落ちる）", sent !== null && (sent as { key: string | null }).key === TEST_API_KEY_SENTINEL);
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  }

  console.log("── ④ 形: 印は1か所（usageEnvAllowLabel）・止めた行には付けない・送った行の3か所に付く");
  {
    const src = readFileSync("app/lib/llm-usage-recorder.ts", "utf8");
    // コメントの中の説明は数えない（行ごとのコメント・塊のコメントを外したコードだけを見る）
    const codeOf = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const code = codeOf(src);
    t("記録の包みは文字の \":allow\" を書かない（コードの中・印は llm-test-mode の1か所）", !code.includes('":allow"') && !code.includes("':allow'") && !code.includes("`:allow`") && code.includes("usageEnvAllowLabel(deps.env ?? null)"));
    t("自己点検: コードの行に書けば見つかる・説明のコメントだけなら数えない", codeOf('const e = env + ":allow";\n  // 印は ":allow"').includes('":allow"') && !codeOf('  // 印は ":allow"\n  /* ":allow" */').includes('":allow"'));
    const send = src.slice(src.indexOf("async function sendAndRecord"), src.indexOf("function buildRow("));
    t("送った行（通信の失敗・答え・途中で切れた）の3か所が rowEnv", (send.match(/buildRow\([^;]*rowEnv\)/g) ?? []).length === 3 && !/buildRow\([^;]*deps\.env \?\? null\)/.test(send));
    const gate = src.slice(src.indexOf("const blocked = testClaudeExitBlock(init, marks);"), src.indexOf("async function sendAndRecord"));
    t("止めた行は印を付けない（deps.env のまま）・印は網を越えた後で決める", /test_blocked", 0, null, deps\.env \?\? null/.test(gate) && gate.indexOf("throw noteTestBlocked") < gate.indexOf("testClaudeAllowedBy("));
    const mode = readFileSync("app/lib/llm-test-mode.ts", "utf8");
    t("数え方は1つ: test-llm-usage・開発サーバの見張り・朝の点検・包みの終わりが同じ関数を使う",
      readFileSync("scripts/test-llm-usage.ts", "utf8").includes("splitTestClaudeUsage(rows)")
      && readFileSync("scripts/lib/dev-server-test-guard.ts", "utf8").includes("splitTestClaudeUsage(rows)")
      && readFileSync("scripts/audit-night-cost.ts", "utf8").includes("splitTestClaudeUsage(list)")
      && readFileSync("scripts/lib/llm-test-harness.ts", "utf8").includes("testModeLib.splitTestClaudeUsage(rows)")
      && mode.includes("export function splitTestClaudeUsage"));
    t("旧の ② の分け方（env の endsWith(\":deepseek-all\") を直に読む）が scripts に残っていない", !readFileSync("scripts/test-llm-usage.ts", "utf8").includes('endsWith(":deepseek-all")'));
  }

  console.log(`\n${pass} ok / ${fail} NG`);
  process.exit(fail === 0 ? 0 : 1);
}
main().catch((e) => { console.error(e); process.exit(1); });
