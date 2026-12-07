// 2026-11-30 作業員L（統括役の了承・案1）: EXAM_LAYER1_SAME_ANSWER（既定 off）— 戦略の層（brain_full）の要求が同じなら何回目でも・off の回の答えでも1番目を返す
// 実行: npx tsx scripts/lib/__tests__/cassette-layer1-same.test.ts（LLM も DB も使わない）
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCassetteFetch, setCassetteTag, flushCassette, layer1SameAnswerOn, layer1KeyOf, type CassetteStats, type CassetteMode } from "../llm-cassette";

const dir = mkdtempSync(join(tmpdir(), "cassette-l1-"));
const stats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
let calls = 0;
const inner = async () => { calls++; return new Response(JSON.stringify({ model: "deepseek-v4-pro", content: [{ type: "text", text: `答え${calls}` }], usage: { input_tokens: 100, output_tokens: 10 } }), { status: 200, headers: { "content-type": "application/json" } }); };
const URL_A = "https://api.anthropic.com/v1/messages";
const req = (content: string, action: string) => ({ method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": action }, body: JSON.stringify({ model: "claude-sonnet-5", messages: [{ role: "user", content }] }) });
const text = async (r: Response) => ((JSON.parse(await r.text()) as { content: Array<{ text: string }> }).content[0].text);
const quiet = () => {};

(async () => {
  // 既定 off・鍵は brain_full だけ
  assert.equal(layer1SameAnswerOn({}), false);
  assert.equal(layer1SameAnswerOn({ EXAM_LAYER1_SAME_ANSWER: "on" }), true);
  assert.equal(layer1KeyOf({ host: "h", path: "/p", action: "brain_fresh", normBody: "x", salt: "" }), null);
  assert.ok(layer1KeyOf({ host: "h", path: "/p", action: "brain_full", normBody: "x", salt: "" }));

  // ① off の回（スイッチの指紋 A）: 回1・回2 で別の答え（今まで通り）。1番目は使い回し用にも書く
  const offEnv = {};
  const fOff = makeCassetteFetch(inner, { mode: "replay", dir, stats: stats("replay"), env: offEnv, log: quiet, envFp: "fpA", transportFp: "" });
  setCassetteTag({ problem: "q001", rep: "1" });
  const o1 = await text(await fOff(URL_A, req("戦略の材料", "brain_full")));
  await flushCassette();
  setCassetteTag({ problem: "q001", rep: "2" });
  const o2 = await text(await fOff(URL_A, req("戦略の材料", "brain_full")));
  await flushCassette();
  assert.notEqual(o1, o2, "off は回ごとに呼ぶ（今まで通り）");
  assert.equal(calls, 2);

  // ② on の回（スイッチの指紋 B）: 同じ要求なら回1も回2も off の1番目の答え・呼ばない
  const onEnv = { EXAM_LAYER1_SAME_ANSWER: "on" };
  const sOn = stats("replay");
  const fOn = makeCassetteFetch(inner, { mode: "replay", dir, stats: sOn, env: onEnv, log: quiet, envFp: "fpB", transportFp: "" });
  for (const rep of ["1", "2"]) {
    setCassetteTag({ problem: "q001", rep });
    const r = await fOn(URL_A, req("戦略の材料", "brain_full"));
    assert.equal(r.headers.get("x-llm-cassette-layer1"), "1");
    assert.equal(await text(r), o1, `on の回${rep}は1番目の答え`);
  }
  assert.equal(calls, 2, "on は呼ばない");
  assert.equal(sOn.total.layer1Same, 2);

  // ③ 要求が違えば今まで通り呼ぶ
  setCassetteTag({ problem: "q001", rep: "1" });
  await fOn(URL_A, req("戦略の材料（違う）", "brain_full"));
  await flushCassette();
  assert.equal(calls, 3);

  // ④ 今回の層（brain_fresh）は使い回さない
  setCassetteTag({ problem: "q001", rep: "1" });
  await fOn(URL_A, req("今回の材料", "brain_fresh"));
  await flushCassette();
  setCassetteTag({ problem: "q001", rep: "2" });
  await fOn(URL_A, req("今回の材料", "brain_fresh"));
  await flushCassette();
  assert.equal(calls, 5, "brain_fresh は回ごとに呼ぶ");

  // ⑤ record の回は使い回さない（録る回は全部呼ぶ）
  const fRec = makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: onEnv, log: quiet, envFp: "fpB", transportFp: "" });
  setCassetteTag({ problem: "q001", rep: "1" });
  await fRec(URL_A, req("戦略の材料", "brain_full"));
  await flushCassette();
  assert.equal(calls, 6);

  rmSync(dir, { recursive: true, force: true });
  console.log("cassette-layer1-same ok 5");
})().catch((e) => { console.error(e); process.exitCode = 1; });
