// 2026-12-25 作業員W2（台帳 #1680・竹内さんの決め 12/24 KB 061d883d「OpenAI の枠が余りそうなら試験でも OpenAI を使ってよい」）
//   試験（LLM_TEST_MODE=deepseek-all）の出口の包み: 審査の事情の網に当たって Claude に行く（＝止まる）呼び出しを、関所が決めた回数だけ OpenAI の余りへ。
//   ① スイッチ（EXAM_OPENAI_SPARE=on）が無い・回数（EXAM_OPENAI_SPARE_MAX_CALLS）が無い／0 なら今まで通り止める ② 回数の内は OpenAI（既定 gpt-6.2-sol）・使い切ったら止める
//   ③ DeepSeek には決して出さない ④ 網に当たらない番は今まで通り DeepSeek ⑤ 入口の読みの道（LLM_TEST_ALLOW_INTAKE_OPENAI）が先・余りの回数を使わない ⑥ 本番の env では道が無い
// 実行: npx tsx app/lib/__tests__/exam-openai-spare-route.test.ts（偽物の fetch・LLM も DB も使わない）
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "dummy";
process.env.LLM_TEST_MODE = "deepseek-all";
const _env = process.env as Record<string, string | undefined>;
delete _env.VERCEL; delete _env.VERCEL_ENV; delete _env.VERCEL_URL; delete _env.NODE_ENV;
delete _env.EXAM_BRAIN_PROVIDER; delete _env.EXAM_WRITER_PROVIDER; delete _env.LLM_TEST_ALLOW_INTAKE_OPENAI; delete _env.LLM_TEST_ALLOW_CLAUDE;
process.env.OPENAI_API_KEY = "dummy";
process.env.DEEPSEEK_API_KEY = "dummy";

const calls = { openai: 0, deepseek: 0, anthropic: 0 };
const models: string[] = [];
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const okJson = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
  if (url.includes("api.openai.com")) { calls.openai++; try { models.push(String((JSON.parse(String(init?.body ?? "{}")) as { model?: string }).model)); } catch { /* */ } return okJson({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.deepseek.com")) { calls.deepseek++; return okJson({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 1 } }); }
  if (url.includes("api.anthropic.com")) { calls.anthropic++; return okJson({ content: [{ type: "text", text: "ok" }], usage: { input_tokens: 10, output_tokens: 1 } }); }
  return okJson([]);
}) as typeof fetch;
const reset = () => { calls.openai = 0; calls.deepseek = 0; calls.anthropic = 0; models.length = 0; };
let ok = 0;

async function main() {
  const alt = await import("../llm-alt-provider");
  const recorder = await import("../llm-usage-recorder");
  const { BUDGET_ROLE_TABLE } = await import("../llm-budget-route");
  globalThis.fetch = stub;
  assert.ok(alt.installAltProvider({ ...process.env, LLM_ALT_PROVIDER: "deepseek", LLM_USAGE_RECORD: "off" } as Record<string, string>), "試験の包みが入る");
  const YUMA2 = "d040f80a-4fae-4fd0-abca-66eb2630906f";
  const send = (action: string, text: string) => globalThis.fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "content-type": "application/json", [recorder.LLM_ACTION_HEADER]: action, [recorder.LLM_CONVERSATION_HEADER]: YUMA2 },
    body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 50, system: "テスト", messages: [{ role: "user", content: text }] }),
  });
  const SENS = "【お客様の今の番】\n夜の仕事をしているので審査が心配です";
  const PLAIN = "【お客様の今の番】\n梅田まで30分以内で探しています";
  const blocked = async (p: Promise<Response>) => { try { await p; return false; } catch (e) { return e instanceof Error && /LLM_TEST_MODE=deepseek-all/.test(e.message); } };

  // ① スイッチなし: 今まで通り止める
  delete _env.EXAM_OPENAI_SPARE; delete _env.EXAM_OPENAI_SPARE_MAX_CALLS;
  reset(); alt.resetExamSpareCallsForTest();
  assert.equal(await blocked(send("brain_full", SENS)), true, "スイッチなし: 止める"); ok++;
  assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 }); ok++;
  // ① スイッチ on でも回数が無い・0 なら止める（関所を通っていない＝今と同じ）
  process.env.EXAM_OPENAI_SPARE = "on";
  reset();
  assert.equal(await blocked(send("brain_full", SENS)), true, "回数なし: 止める"); ok++;
  process.env.EXAM_OPENAI_SPARE_MAX_CALLS = "0";
  assert.equal(await blocked(send("reply_generate", SENS)), true, "回数 0: 止める"); ok++;
  assert.deepEqual(calls, { openai: 0, deepseek: 0, anthropic: 0 }); ok++;
  assert.equal(alt.examSpareCallsTaken(), 0, "止めた番は数えない"); ok++;

  // ② 回数 2: 2回は OpenAI（既定のモデル）・3回目は止める
  process.env.EXAM_OPENAI_SPARE_MAX_CALLS = "2";
  reset();
  assert.equal((await send("brain_full", SENS)).status, 200); ok++;
  assert.equal((await send("reply_generate", SENS)).status, 200); ok++;
  assert.deepEqual(calls, { openai: 2, deepseek: 0, anthropic: 0 }, "OpenAI に2回・③ DeepSeek に出さない"); ok++;
  assert.deepEqual(models, [alt.OPENAI_DEFAULT_MODEL, alt.OPENAI_DEFAULT_MODEL], "既定のモデル"); ok++;
  assert.equal(alt.examSpareCallsTaken(), 2); ok++;
  assert.equal(await blocked(send("brain_full", SENS)), true, "使い切ったら止める"); ok++;
  assert.deepEqual(calls, { openai: 2, deepseek: 0, anthropic: 0 }); ok++;

  // ④ 網に当たらない番は今まで通り DeepSeek（回数を使わない）
  reset(); alt.resetExamSpareCallsForTest();
  await send("brain_full", PLAIN);
  assert.deepEqual(calls, { openai: 0, deepseek: 1, anthropic: 0 }, "網に当たらない番は DeepSeek"); ok++;
  assert.equal(alt.examSpareCallsTaken(), 0); ok++;

  // ⑤ 入口の読みの道が先（統括の係のモデル）・余りの回数を使わない
  process.env.LLM_TEST_ALLOW_INTAKE_OPENAI = "on";
  reset();
  assert.equal((await send("conductor_intake", SENS)).status, 200); ok++;
  assert.deepEqual(models, [BUDGET_ROLE_TABLE.conductor.model], "入口の読みは統括の係のモデル"); ok++;
  assert.equal(alt.examSpareCallsTaken(), 0, "入口の読みは余りの回数を使わない"); ok++;
  delete _env.LLM_TEST_ALLOW_INTAKE_OPENAI;

  // モデルの指定
  process.env.EXAM_OPENAI_SPARE_MODEL = "gpt-6.1-terra";
  reset();
  await send("brain_fresh", SENS);
  assert.deepEqual(models, ["gpt-6.1-terra"], "EXAM_OPENAI_SPARE_MODEL"); ok++;
  delete _env.EXAM_OPENAI_SPARE_MODEL;

  // ⑥ 本番の env（Vercel）では道が無い・鍵が無ければ無い
  assert.equal(alt.examSpareTarget({ EXAM_OPENAI_SPARE: "on", OPENAI_API_KEY: "x", LLM_TEST_MODE: "deepseek-all", VERCEL: "1", VERCEL_ENV: "production" }), null, "本番では null"); ok++;
  assert.equal(alt.examSpareTarget({ EXAM_OPENAI_SPARE: "on", LLM_TEST_MODE: "deepseek-all" }), null, "鍵が無ければ null"); ok++;
  assert.equal(alt.takeExamSpareCall({ EXAM_OPENAI_SPARE_MAX_CALLS: "abc" }), false, "回数が数でなければ使わない"); ok++;

  // ⑦ 2026-12-25 作業員W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）:
  //   名簿（EXAM_OPENAI_SPARE_PROBLEMS）と回の印（EXAM_OPENAI_SPARE_NOW）。名簿の問題の回は網に当たらない番も OpenAI・名簿の外は今まで通り・回数の数えには戻らない
  const PB = await import("../exam-spare-problem");
  delete _env.EXAM_OPENAI_SPARE_MAX_CALLS;
  process.env.EXAM_OPENAI_SPARE = "on";
  process.env.EXAM_OPENAI_SPARE_PROBLEMS = "q622,q693";
  process.env.EXAM_OPENAI_SPARE_NOW = "q622#1";
  reset(); alt.resetExamSpareCallsForTest(); PB.resetSpareProblemStatsForTest();
  assert.equal((await send("brain_full", SENS)).status, 200, "名簿の問題: 網に当たる番は OpenAI（回数が無くても）"); ok++;
  assert.equal((await send("brain_fresh", PLAIN)).status, 200); ok++;
  assert.deepEqual(calls, { openai: 2, deepseek: 0, anthropic: 0 }, "名簿の問題: 網に当たらない番も OpenAI（main と on で同じ送り先・DeepSeek に出さない）"); ok++;
  assert.deepEqual(PB.spareProblemStats(), { calls: 2, reps: 1, problems: 1, capped: 0, blockedAssigned: 0 }); ok++;
  // 名簿の外の問題: 網に当たる番は止める・当たらない番は DeepSeek（回数 EXAM_OPENAI_SPARE_MAX_CALLS があっても回数の道に戻らない）
  process.env.EXAM_OPENAI_SPARE_NOW = "q700#1";
  process.env.EXAM_OPENAI_SPARE_MAX_CALLS = "5";
  reset();
  assert.equal(await blocked(send("brain_full", SENS)), true, "名簿の外: 止める"); ok++;
  await send("brain_full", PLAIN);
  assert.deepEqual(calls, { openai: 0, deepseek: 1, anthropic: 0 }, "名簿の外: 網に当たらない番は DeepSeek"); ok++;
  assert.equal(PB.spareProblemStats().blockedAssigned, 0, "名簿の外の止まりは数えない（main と on で同じく止まる）"); ok++;
  // 名簿 "-"＝問題ごとに決めて回す問題なし（前（main）との比べの回・余りが無い晩）
  process.env.EXAM_OPENAI_SPARE_PROBLEMS = "-"; process.env.EXAM_OPENAI_SPARE_NOW = "q622#1";
  reset();
  assert.equal(await blocked(send("brain_full", SENS)), true, "名簿 - : 止める"); ok++;
  await send("brain_fresh", PLAIN);
  assert.deepEqual(calls, { openai: 0, deepseek: 1, anthropic: 0 }, "名簿 - : 網に当たらない番は DeepSeek"); ok++;
  delete _env.EXAM_OPENAI_SPARE_MAX_CALLS;
  // 1回の答えの上限: 2回まで OpenAI・その後の網に当たらない番は DeepSeek のまま・網に当たる番は止めて数える
  process.env.EXAM_OPENAI_SPARE_PROBLEMS = "q622"; process.env.EXAM_OPENAI_SPARE_NOW = "q622#2"; process.env.EXAM_OPENAI_SPARE_PER_REP_MAX = "2";
  reset(); PB.resetSpareProblemStatsForTest();
  await send("brain_full", SENS); await send("reply_generate", PLAIN);
  assert.deepEqual(calls, { openai: 2, deepseek: 0, anthropic: 0 }); ok++;
  await send("brain_fresh", PLAIN);
  assert.deepEqual(calls, { openai: 2, deepseek: 1, anthropic: 0 }, "上限の後の網に当たらない番は DeepSeek のまま"); ok++;
  assert.equal(await blocked(send("brain_full", SENS)), true, "上限の後の網に当たる番は止める"); ok++;
  const st = PB.spareProblemStats();
  assert.equal(st.blockedAssigned, 1, "名簿の問題なのに止めた回を数える（流れの点検の赤）"); ok++;
  assert.equal(st.capped, 2, "上限で断った回"); ok++;
  // 次の回（印が替わる）は上限を数え直す
  process.env.EXAM_OPENAI_SPARE_NOW = "q622#3";
  reset();
  assert.equal((await send("brain_full", SENS)).status, 200); ok++;
  assert.deepEqual(calls, { openai: 1, deepseek: 0, anthropic: 0 }, "上限は1回の答えごと"); ok++;
  delete _env.EXAM_OPENAI_SPARE_PER_REP_MAX;
  // 入口の読み: 入口の道が on なら、名簿の問題の網に当たらない番も統括の係のモデル（網に当たった時の道と揃える）
  process.env.LLM_TEST_ALLOW_INTAKE_OPENAI = "on";
  reset();
  await send("conductor_intake", PLAIN);
  assert.deepEqual(models, [BUDGET_ROLE_TABLE.conductor.model], "名簿の問題の入口の読みは統括の係のモデル"); ok++;
  delete _env.LLM_TEST_ALLOW_INTAKE_OPENAI;
  // スイッチ（EXAM_OPENAI_SPARE）が無ければ名簿があっても回さない（今まで通り）
  delete _env.EXAM_OPENAI_SPARE;
  reset();
  await send("brain_full", PLAIN);
  assert.deepEqual(calls, { openai: 0, deepseek: 1, anthropic: 0 }, "EXAM_OPENAI_SPARE が無ければ名簿があっても DeepSeek"); ok++;
  assert.equal(await blocked(send("brain_full", SENS)), true); ok++;
  delete _env.EXAM_OPENAI_SPARE_PROBLEMS; delete _env.EXAM_OPENAI_SPARE_NOW;

  console.log(`exam-openai-spare-route ok ${ok}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
