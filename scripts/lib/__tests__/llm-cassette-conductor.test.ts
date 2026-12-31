// 実行: npx tsx scripts/lib/__tests__/llm-cassette-conductor.test.ts（自己完結・LLM も DB も使わない・作り文だけ）
// 2026-12-29 作業員W1（台帳 #2064・統括役の今回だけの許し「llm-cassette.ts はその1か所だけ」）:
//   入口の係を OpenAI に回す回（EXAM_CONDUCTOR_PROVIDER=openai）の録音の鍵（actionModelOverride の入口の節）。
//   止める事（統括役の2つ）:
//   ① off（無い・off・空・ほかの値）の時は鍵が1字も変わらない＝今までの入口の録音がそのまま当たる
//   ② on の時は前の DeepSeek の入口の録音と鍵が分かれる（strict は呼ばずに止める）
//   ほか:
//   ③ ブレインの鍵は入口の切り替えで変わらない・入口の鍵はブレインの切り替えで変わらない（ブレインの切り替えは今まで通りブレインの鍵を分ける）
//   ④ 名札の無い埋め込み（入口の学びの下ごしらえ・api.openai.com/v1/embeddings）は on でも鍵が変わらない
//   ⑤ on で録った物は on の回で当たる・off の回には返らない・モデルを替えた回（EXAM_CONDUCTOR_MODEL）とは分かれる・係の表のモデルが同じなら同じ鍵
//   ⑥ 形: 入口の節はブレイン・書き手の節の後、名札ごとの DeepSeek のモデル（LLM_TEST_DS_MODEL_BY_ACTION）の早い戻りより前・名札の判定は送り先と同じ関数
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCassetteFetch, flushCassette, setCassetteTag, type CassetteStats, type CassetteMode } from "../llm-cassette";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const dir = mkdtempSync(join(tmpdir(), "cassette-conductor-"));
const newStats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
let innerCalls = 0;
const inner = async (input: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
  innerCalls++;
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  const body = url.includes("/v1/embeddings")
    ? { model: "text-embedding-3-small", data: [{ embedding: [0.1, 0.2, innerCalls] }], usage: { prompt_tokens: 5, total_tokens: 5 } }
    : { model: "deepseek-v4-pro", content: [{ type: "text", text: `答え${innerCalls}` }], usage: { input_tokens: 100, output_tokens: 10 } };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
};
const ANTH = "https://api.anthropic.com/v1/messages";
const EMB = "https://api.openai.com/v1/embeddings";
const TEXT = "作り文: 梅田まで30分以内で探しています";
const anth = (action: string) => ({ method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": action },
  body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 50, system: "入口の読み（試験の作り文）", messages: [{ role: "user", content: TEXT }] }) });
const emb = () => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "text-embedding-3-small", input: ["作り文: 入口の学びの下ごしらえ"] }) });
const quiet = () => {};
/** 1回だけ通す（毎回新しい包み＝同じ鍵の n 回目は 0 から）。envFp・transportFp は空（.env.local を読まない） */
async function run(mode: CassetteMode, env: Record<string, string>, url: string, init: RequestInit) {
  const f = makeCassetteFetch(inner, { mode, dir, stats: newStats(mode), env, log: quiet, envFp: "", transportFp: "" });
  const before = innerCalls;
  const r = await f(url, init);
  const text = await r.text();
  await flushCassette();
  return { status: r.status, src: r.headers.get("x-llm-cassette"), called: innerCalls - before, text };
}

(async () => {
  setCassetteTag({ problem: "q900", rep: "1" });
  const ON = { EXAM_CONDUCTOR_PROVIDER: "openai" };

  // 今までの回（スイッチなし）で録る: 入口・ブレイン・埋め込み
  const recI = await run("record", {}, ANTH, anth("conductor_intake"));
  const recB = await run("record", {}, ANTH, anth("brain_full"));
  const recE = await run("record", {}, EMB, emb());
  // 録った答えは包みの内側の答えがそのまま返る（印 x-llm-cassette は付かない・replay／miss でない）
  ok("録る: 入口・ブレイン・埋め込み（スイッチなし＝今までの回）", [recI, recB, recE].every((x) => x.status === 200 && x.called === 1 && x.src !== "replay" && x.src !== "miss"), JSON.stringify([recI, recB, recE].map((x) => [x.status, x.called, x.src])));

  // ① off は鍵が1字も変わらない
  // 2026-12-30 統括役: 束の型の点検（tsc-bundle-1230）で TS2345（配列の要素が欄の無い形の和になり Record<string, string> に入らない）→ 型を付けた（中身は同じ）
  const offEnvs: Array<Record<string, string>> = [{}, { EXAM_CONDUCTOR_PROVIDER: "off" }, { EXAM_CONDUCTOR_PROVIDER: "" }, { EXAM_CONDUCTOR_PROVIDER: "deepseek" }, { EXAM_CONDUCTOR_PROVIDER: "on" }, { EXAM_CONDUCTOR_MODEL: "gpt-6.2-sol" }];
  for (const env of offEnvs) {
    const h = await run("strict", env, ANTH, anth("conductor_intake"));
    ok(`① off（${JSON.stringify(env)}）: 今までの入口の録音が当たる（呼ばない）`, h.status === 200 && h.src === "replay" && h.called === 0 && h.text === recI.text, JSON.stringify({ status: h.status, src: h.src }));
  }

  // ② on は前の DeepSeek の入口の録音と分かれる
  const m = await run("strict", ON, ANTH, anth("conductor_intake"));
  ok("② on: 前の DeepSeek の入口の録音を返さない（strict は呼ばずに止める）", m.status === 400 && m.src === "miss" && m.called === 0, JSON.stringify({ status: m.status, src: m.src }));

  // ③ ほかの係の鍵とは互いに独立
  const b1 = await run("strict", ON, ANTH, anth("brain_full"));
  ok("③ ブレインの鍵は入口の切り替えで変わらない", b1.status === 200 && b1.src === "replay" && b1.text === recB.text);
  const i2 = await run("strict", { EXAM_BRAIN_PROVIDER: "openai" }, ANTH, anth("conductor_intake"));
  ok("③ 入口の鍵はブレインの切り替えで変わらない", i2.status === 200 && i2.src === "replay" && i2.text === recI.text);
  const b2 = await run("strict", { EXAM_BRAIN_PROVIDER: "openai" }, ANTH, anth("brain_full"));
  ok("③（参考）ブレインの切り替えは今まで通りブレインの鍵を分ける", b2.status === 400 && b2.called === 0);

  // ④ 名札の無い埋め込みは on でも同じ鍵
  const e1 = await run("strict", ON, EMB, emb());
  ok("④ 名札の無い埋め込みは on でも鍵が変わらない", e1.status === 200 && e1.src === "replay" && e1.text === recE.text);

  // ⑤ on で録った物
  const recOn = await run("record", ON, ANTH, anth("conductor_intake"));
  ok("⑤ on で録る（本当に呼ぶ）", recOn.status === 200 && recOn.called === 1 && recOn.text !== recI.text);
  const hOn = await run("strict", ON, ANTH, anth("conductor_intake"));
  ok("⑤ on で録った物は on の回で当たる", hOn.status === 200 && hOn.called === 0 && hOn.text === recOn.text);
  const hOff = await run("strict", {}, ANTH, anth("conductor_intake"));
  ok("⑤ on で録った物は off の回に返らない（off は前の録音のまま）", hOff.status === 200 && hOff.text === recI.text);
  const hModel = await run("strict", { ...ON, EXAM_CONDUCTOR_MODEL: "gpt-6.2-sol" }, ANTH, anth("conductor_intake"));
  ok("⑤ モデルを替えた回とは分かれる", hModel.status === 400 && hModel.called === 0);
  const hTable = await run("strict", { ...ON, LLM_BUDGET_ROLE_MODELS: "brain=gpt-6.2-sol" }, ANTH, anth("conductor_intake"));
  ok("⑤ 係の表に入口のモデルが無ければ同じ鍵（既定のモデル）", hTable.status === 200 && hTable.text === recOn.text);
  const hTable2 = await run("strict", { ...ON, LLM_BUDGET_ROLE_MODELS: "conductor=gpt-6-luna" }, ANTH, anth("conductor_intake"));
  ok("⑤ 係の表で入口のモデルを替えた回とは分かれる", hTable2.status === 400 && hTable2.called === 0);

  // ⑥ 形
  const src = readFileSync("scripts/lib/llm-cassette.ts", "utf8");
  const fn = src.slice(src.indexOf("function actionModelOverride("), src.indexOf("export type CassetteMode"));
  const iBrain = fn.indexOf("(env.EXAM_BRAIN_PROVIDER ?? \"\")"), iWriter = fn.indexOf("(env.EXAM_WRITER_PROVIDER ?? \"\")"), iCond = fn.indexOf("(env.EXAM_CONDUCTOR_PROVIDER ?? \"\")"), iDs = fn.indexOf("if (!(env.LLM_TEST_DS_MODEL_BY_ACTION ?? \"\").trim()) return null;");
  ok("⑥ 形: 入口の節はブレイン・書き手の節の後・名札ごとの DeepSeek のモデルの早い戻りより前", iBrain > 0 && iWriter > iBrain && iCond > iWriter && iDs > iCond, JSON.stringify({ iBrain, iWriter, iCond, iDs }));
  ok("⑥ 形: 名札の判定とモデルは送り先（llm-alt-provider）と同じ関数", fn.includes("isExamConductorRouteName(action)") && fn.includes("`openai-conductor:${examConductorModelOf(env)}`"));

  rmSync(dir, { recursive: true, force: true });
  console.log(`llm-cassette-conductor: ${pass} ok / ${fail} NG`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
