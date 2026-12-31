// 2027-01-01 作業員W1（#2193 案1・統括役 01/01「読めない答えは使える答えではない・1回だけ呼び直す・固定の目的は読める1番目の共有で保つ」）:
//   1番目に固定（EXAM_LAYER1_SAME_ANSWER・戦略の層 brain_full）は、brain-core と同じ読み（checkpoint-format の parseBrainJsonText）で読める答えだけ。
//   分かれ道: l1 があり読める→固定／l1 があり読めない→使わない（layer1Skip）→ふつうの n 番目の道（本当に呼ぶ）／l1 が無い→呼んで、読めた時だけ l1 に残す。
//   ⑤（#2193 ②・統括役 01/01「型ごと閉じます」）: probe の近い録音（stub）も、ブレインの名札は読める答えだけを選ぶ（無ければ止める）。
// 実行: npx tsx scripts/lib/__tests__/cassette-layer1-readable.test.ts（LLM も DB も使わない・tmp の録音の置き場と差し替えた fetch・答えは作り文）
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  makeCassetteFetch, setCassetteTag, flushCassette, readEntry, entryFile, layer1KeyOf, cassetteSalt, normalizeBody,
  brainAnswerReadable, brainJsonReaderOf, layer1NoteOf, BRAIN_JSON_ACTIONS, type CassetteStats, type CassetteMode,
} from "../llm-cassette";
import { parseBrainJsonText } from "../../../app/lib/checkpoint-format";

const dir = mkdtempSync(join(tmpdir(), "cassette-l1r-"));
const stats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
const quiet = () => {};
const HOST = "api.anthropic.com", PATH = "/v1/messages", URL_A = `https://${HOST}${PATH}`;
const ON = { EXAM_LAYER1_SAME_ANSWER: "on" };
// 作りの答え（本文は作り文）: 読める／閉じていない（録音の読めない答えの 90% の形）／末尾のカンマ（今の読みでは読めない・#2191 の後は読める＝読みの比べだけに使う）
const OK_A = '{"reply_direction": "返信", "n": "A"}';
const OK_B = '{"reply_direction": "返信", "n": "B"}';
const OK_C = '{"reply_direction": "AIX", "n": "C"}';
const OK_D = '{"reply_direction": "返信", "n": "D"}';
const BROKEN = '{"reply_direction": "返信", "aix": {"button": "物件確認", "note": "途中で終わった答え"';
const TRAIL = '{"a": 1, "b": [1, 2,],}';

let calls = 0;
const queue: Array<{ body: string; ct?: string }> = [];
const answerBody = (text: string) => JSON.stringify({ model: "deepseek-v4-pro", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 100, output_tokens: 10 } });
const say = (...texts: string[]) => { for (const t of texts) queue.push({ body: answerBody(t) }); };
const inner = async () => {
  const a = queue.shift();
  if (!a) throw new Error("思っていない本当の呼び出し（作りの答えが無い）");
  calls++;
  return new Response(a.body, { status: 200, headers: { "content-type": a.ct ?? "application/json" } });
};
const req = (content: string, action: string) => ({ method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": action }, body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 4000, messages: [{ role: "user", content }] }) });
const textOf = async (r: Response) => ((JSON.parse(await r.text()) as { content: Array<{ text: string }> }).content[0].text);
const l1KeyFor = (content: string, env: Record<string, string | undefined>) =>
  layer1KeyOf({ host: HOST, path: PATH, action: "brain_full", normBody: normalizeBody(req(content, "brain_full").body, env), salt: cassetteSalt(env, HOST, null) })!;
const l1Text = (content: string, env: Record<string, string | undefined> = ON): string | null => {
  const e = readEntry(dir, l1KeyFor(content, env));
  if (!e) return null;
  return (JSON.parse(e.responses[0].body) as { content: Array<{ text: string }> }).content[0].text;
};
/** 前の版（直す前）で固定された読めない1番目を、そのまま置き場に書く（今ある読めない l1 の形） */
const plantBrokenL1 = (content: string, env: Record<string, string | undefined> = ON) => {
  const key = l1KeyFor(content, env);
  mkdirSync(join(dir, key.slice(0, 2)), { recursive: true });
  writeFileSync(entryFile(dir, key), JSON.stringify({
    key, host: HOST, path: PATH, action: "brain_full", reqModel: null, tag: { problem: "q900", rep: "1" }, firstAt: "2026-12-20T00:00:00.000Z",
    normBody: normalizeBody(req(content, "brain_full").body, env),
    responses: [{ at: "2026-12-20T00:00:00.000Z", status: 200, contentType: "application/json", body: answerBody(BROKEN), usage: { model: "deepseek-v4-pro", input_uncached: 100, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 10 }, usd: 0.01 }],
  }));
};
let pass = 0, fail = 0;
const ok = (c: boolean, name: string) => { if (c) pass++; else { fail++; console.error(`NG: ${name}`); } };

(async () => {
  // ─── ④ 読みは1つの物（写しを作らない）───
  ok(brainJsonReaderOf() === parseBrainJsonText, "録音の読み＝brain-core の読みの正本そのもの（同じ関数）");
  for (const t of [OK_A, BROKEN, TRAIL, '前置き {"a": "改\n行"} 後ろ', "波かっこ無し", "{}", '{"a":1}{"b":2}', ""]) {
    ok(brainAnswerReadable(answerBody(t)) === (parseBrainJsonText(t) !== null), `読めるか＝parseBrainJsonText と同じ（${t.slice(0, 12)}）`);
  }
  ok(brainAnswerReadable(answerBody(OK_A)) === true && brainAnswerReadable(answerBody(BROKEN)) === false, "読める true・閉じていない false");
  ok(brainAnswerReadable(JSON.stringify({ choices: [{ message: { content: OK_A } }] })) === true && brainAnswerReadable(JSON.stringify({ choices: [{ message: { content: BROKEN } }] })) === false, "OpenAI 互換の choices も同じ読み");
  ok(brainAnswerReadable(JSON.stringify({ content: [{ type: "thinking", thinking: "x" }] })) === false, "text の塊が無い＝brain-core は空を読む＝読めない");
  ok(brainAnswerReadable("event: message\ndata: {}\n\n") === null && brainAnswerReadable(JSON.stringify({ x: 1 })) === null && brainAnswerReadable(null) === null, "本文が JSON でない・入れ物が無い＝分からない（今まで通り）");
  ok(brainJsonReaderOf({}) === null && brainJsonReaderOf({ parseBrainJsonText: 1 }) === null && brainAnswerReadable(answerBody(BROKEN), null) === null, "正本の関数が無い版（main の子で main の app/lib が古い）＝分からない（落ちない・今まで通り）");

  // ─── ① 読めない→送り直しで読める（録る形・l1 が無い）───
  const s1 = stats("record");
  const f1 = makeCassetteFetch(inner, { mode: "record", dir, stats: s1, env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q001", rep: "1" });
  say(BROKEN, OK_A);
  ok(await textOf(await f1(URL_A, req("戦略の材料1", "brain_full"))) === BROKEN, "1回目は本当に呼んだ読めない答え");
  await flushCassette();
  ok(readEntry(dir, l1KeyFor("戦略の材料1", ON)) === null, "読めない答えは1番目に残さない");
  const r1b = await f1(URL_A, req("戦略の材料1", "brain_full")); // brain-core の json-retry（同じ要求）
  ok(r1b.headers.get("x-llm-cassette-layer1") !== "1" && await textOf(r1b) === OK_A, "送り直しは本当に呼んで読める答え（本番と同じ）");
  await flushCassette();
  ok(calls === 2 && l1Text("戦略の材料1") === OK_A, "読めた答えが1番目になる");
  ok(!(s1.total.layer1Skip ?? 0) && !(s1.total.layer1Same ?? 0), "l1 が無い時は固定も見送りも数えない");

  // ─── ①b 今ある読めない l1（直す前に固定された物）＝使わない→本当に呼ぶ→読める答えで書き直す ───
  plantBrokenL1("戦略の材料2");
  const s2 = stats("record");
  const f2 = makeCassetteFetch(inner, { mode: "record", dir, stats: s2, env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q002", rep: "1" });
  say(OK_B);
  const r2 = await f2(URL_A, req("戦略の材料2", "brain_full"));
  ok(r2.headers.get("x-llm-cassette-layer1") !== "1" && await textOf(r2) === OK_B, "読めない1番目は返さず本当に呼ぶ");
  await flushCassette();
  ok(calls === 3 && l1Text("戦略の材料2") === OK_B, "読めない1番目を読める答えで書き直す");
  ok(s2.total.layer1Skip === 1 && !(s2.total.layer1Same ?? 0) && s2.total.replayed === 0, "見送りを layer1Skip に数える（再生には入れない）");
  ok(layer1NoteOf({ total: s2.total }) === "・読めない1番目を使わなかった 1要求（送り直しは本当に呼んだ・#2193）", "cost.json の1行（読めない1番目を使わなかった n要求）");
  ok(layer1NoteOf({ total: { layer1Same: 3, layer1Skip: 2 } }) === "・1つ目に固定 3要求（戦略の層・EXAM_LAYER1_SAME_ANSWER）・読めない1番目を使わなかった 2要求（送り直しは本当に呼んだ・#2193）", "固定と見送りの両方");
  ok(layer1NoteOf({ total: { layer1Same: 3 } }) === "・1つ目に固定 3要求（戦略の層・EXAM_LAYER1_SAME_ANSWER）" && layer1NoteOf({ total: { layer1Skip: 0 } }) === "" && layer1NoteOf(null) === "", "見送り 0 の時は今までの文のまま");

  // ─── ② 次の回は読める1番目に固定（on の回・別のスイッチの指紋・録る形と replay）───
  const s3 = stats("record");
  const f3 = makeCassetteFetch(inner, { mode: "record", dir, stats: s3, env: ON, log: quiet, envFp: "fpOn", transportFp: "" });
  for (const [content, want, problem] of [["戦略の材料1", OK_A, "q001"], ["戦略の材料2", OK_B, "q002"]] as const) {
    setCassetteTag({ problem, rep: "2" });
    const r = await f3(URL_A, req(content, "brain_full"));
    ok(r.headers.get("x-llm-cassette-layer1") === "1" && await textOf(r) === want, `次の回（on・録る形）は読める1番目に固定（${problem}）`);
  }
  ok(calls === 3 && s3.total.layer1Same === 2 && !(s3.total.layer1Skip ?? 0), "固定の回は呼ばない");
  const f3r = makeCassetteFetch(inner, { mode: "replay", dir, stats: stats("replay"), env: ON, log: quiet, envFp: "fpOn", transportFp: "" });
  setCassetteTag({ problem: "q002", rep: "1" });
  ok(await textOf(await f3r(URL_A, req("戦略の材料2", "brain_full"))) === OK_B && calls === 3, "replay の回も読める1番目に固定");

  // ─── ②b replay の回・今ある読めない l1・本当の答えもまた読めない → 2回目の送り直しで読める ───
  plantBrokenL1("戦略の材料3");
  const s4 = stats("replay");
  const f4 = makeCassetteFetch(inner, { mode: "replay", dir, stats: s4, env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q003", rep: "1" });
  say(BROKEN, OK_C);
  ok(await textOf(await f4(URL_A, req("戦略の材料3", "brain_full"))) === BROKEN, "1回目: 読めない l1 は使わず本当に呼んだ（その答えもまた読めない）");
  await flushCassette();
  ok(l1Text("戦略の材料3") === BROKEN, "本当の答えも読めなければ l1 は書き直さない（前の読めない物のまま）");
  ok(await textOf(await f4(URL_A, req("戦略の材料3", "brain_full"))) === OK_C, "送り直し: 録った n 番目が無い→本当に呼ぶ→読める");
  await flushCassette();
  ok(calls === 5 && l1Text("戦略の材料3") === OK_C && s4.total.layer1Skip === 2, "読める答えで書き直し・見送り 2");
  const f4b = makeCassetteFetch(inner, { mode: "replay", dir, stats: stats("replay"), env: ON, log: quiet, envFp: "fpOn", transportFp: "" });
  setCassetteTag({ problem: "q003", rep: "1" });
  ok(await textOf(await f4b(URL_A, req("戦略の材料3", "brain_full"))) === OK_C && calls === 5, "次の回は書き直した読める1番目に固定");

  // ─── ③ ほかの名札は変わらない（今回の層 brain_fresh・ほかの名札・分からない形）───
  const s5 = stats("replay");
  const f5 = makeCassetteFetch(inner, { mode: "replay", dir, stats: s5, env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q004", rep: "1" });
  say(BROKEN);
  ok(await textOf(await f5(URL_A, req("今回の材料", "brain_fresh"))) === BROKEN, "brain_fresh の読めない答えは今まで通り録って返す");
  await flushCassette();
  const f5b = makeCassetteFetch(inner, { mode: "replay", dir, stats: stats("replay"), env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q004", rep: "1" });
  ok(await textOf(await f5b(URL_A, req("今回の材料", "brain_fresh"))) === BROKEN && calls === 6, "brain_fresh の録った読めない答えは今まで通り再生（固定の道は通らない）");
  ok(!(s5.total.layer1Skip ?? 0), "brain_fresh は見送りを数えない");
  setCassetteTag({ problem: "q004", rep: "1" });
  say("ただの文の答え");
  ok(await textOf(await f5(URL_A, req("書く材料", "reply_writer"))) === "ただの文の答え" && calls === 7, "ほかの名札（書く役）は今まで通り");
  await flushCassette();
  // 分からない形（本文が JSON でない）は今まで通り1番目に残して固定
  const f6 = makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: ON, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q005", rep: "1" });
  queue.push({ body: "event: message_start\ndata: {}\n\n", ct: "text/event-stream" });
  await (await f6(URL_A, req("戦略の材料5", "brain_full"))).text();
  await flushCassette();
  const k5 = l1KeyFor("戦略の材料5", ON);
  ok(existsSync(entryFile(dir, k5)) && readFileSync(entryFile(dir, k5), "utf8").includes("message_start"), "分からない形は今まで通り1番目に残す");
  const f6b = makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: ON, log: quiet, envFp: "fpOn", transportFp: "" });
  const r6 = await f6b(URL_A, req("戦略の材料5", "brain_full"));
  ok(r6.headers.get("x-llm-cassette-layer1") === "1" && calls === 8, "分からない形の1番目は今まで通り固定");
  // スイッチが off（EXAM_LAYER1_SAME_ANSWER なし）の回は固定しない（今まで通り）・残す手は読めない答えを残さない
  const f7 = makeCassetteFetch(inner, { mode: "record", dir, stats: stats("record"), env: {}, log: quiet, envFp: "fpOff", transportFp: "" });
  setCassetteTag({ problem: "q006", rep: "1" });
  say(BROKEN, OK_D);
  ok(await textOf(await f7(URL_A, req("戦略の材料6", "brain_full"))) === BROKEN, "off の回も本当に呼ぶ（今まで通り）");
  await flushCassette();
  ok(l1Text("戦略の材料6", {}) === null, "off の回も読めない答えは1番目に残さない");
  ok(await textOf(await f7(URL_A, req("戦略の材料6", "brain_full"))) === OK_D && calls === 10, "off の回の送り直し（今まで通り本当に呼ぶ）");
  await flushCassette();
  ok(l1Text("戦略の材料6", {}) === OK_D, "off の回の読める答えは1番目に残す（on の回が使える・今まで通り）");

  // ─── ⑤ #2193 ②（統括役 01/01「同じ型（読めない答えを使い回す）が別の道に残っているので、型ごと閉じます」）: probe の近い録音（stub）───
  //   ブレインの名札（BRAIN_JSON_ACTIONS）は、近い録音の答えのうち読める物だけを stub に選ぶ。読める物が無ければ strict と同じに止める（読めない答えを返さない）。
  //   ほかの名札（文の答え）と読めるかが分からない形は今まで通り。別の置き場（dir2）＝上の録音と混ぜない
  ok([...BRAIN_JSON_ACTIONS].sort().join(",") === "brain_fresh,brain_fresh_claude,brain_full", "ブレインの名札は3つ（brain-core が tryParseBrainJson で読む物）");
  const dir2 = mkdtempSync(join(tmpdir(), "cassette-l1r-stub-"));
  const plantNear = (problem: string, action: string, bodies: string[]) => {
    const key = createHash("sha256").update(`近い録音 ${problem} ${action}`).digest("hex");
    mkdirSync(join(dir2, key.slice(0, 2)), { recursive: true });
    writeFileSync(entryFile(dir2, key), JSON.stringify({
      key, host: HOST, path: PATH, action, reqModel: "claude-sonnet-5", tag: { problem, rep: "1" }, firstAt: "2026-12-20T00:00:00.000Z",
      normBody: normalizeBody(req(`録ってある近い材料 ${problem}`, action).body, {}),
      responses: bodies.map((body) => ({ at: "2026-12-20T00:00:00.000Z", status: 200, contentType: body.startsWith("event:") ? "text/event-stream" : "application/json", body, usage: { model: "deepseek-v4-pro", input_uncached: 100, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 10 }, usd: 0.01 })),
    }));
  };
  plantNear("q910", "brain_full", [answerBody(BROKEN), answerBody(OK_A)]);
  plantNear("q911", "brain_full", [answerBody(BROKEN)]);
  plantNear("q912", "brain_fresh_claude", [answerBody(BROKEN), answerBody(OK_C)]);
  plantNear("q913", "brain_fresh", [answerBody(BROKEN), answerBody(OK_B)]);
  plantNear("q914", "reply_writer", [answerBody("ただの文の答え（録ってある）")]);
  plantNear("q915", "brain_full", ["event: message_start\ndata: {}\n\n"]);
  const s8: CassetteStats = { ...stats("probe"), dir: dir2 };
  const f8 = makeCassetteFetch(inner, { mode: "probe", dir: dir2, stats: s8, env: {}, log: quiet, envFp: "fpOn", transportFp: "" });
  const callsBefore8 = calls;
  const probe = (problem: string, action: string) => { setCassetteTag({ problem, rep: "1" }); return f8(URL_A, req(`今の材料 ${problem}`, action)); };
  const r910 = await probe("q910", "brain_full");
  ok(r910.headers.get("x-llm-cassette-stub") === "1" && await textOf(r910) === OK_A, "brain_full の近い録音: 読めない1番目は選ばず、読める2番目を stub に");
  ok(await textOf(await probe("q910", "brain_full")) === OK_A, "送り直し（同じ要求）も同じ読める stub（off と on で同じ物を引く）");
  const r911 = await probe("q911", "brain_full");
  ok(r911.status === 400 && r911.headers.get("x-llm-cassette-stub") === null && r911.headers.get("x-llm-cassette") === "miss", "読める答えが無い近い録音は stub にしない＝strict と同じに止める（読めない答えを返さない）");
  const r912 = await probe("q912", "brain_fresh_claude");
  ok(r912.headers.get("x-llm-cassette-stub") === "1" && await textOf(r912) === OK_C, "brain_fresh_claude（取り直し）も読める答えを stub に");
  const r913 = await probe("q913", "brain_fresh");
  ok(r913.headers.get("x-llm-cassette-stub") === "1" && await textOf(r913) === OK_B, "brain_fresh（今回の層）も読める答えを stub に");
  const r914 = await probe("q914", "reply_writer");
  ok(r914.headers.get("x-llm-cassette-stub") === "1" && await textOf(r914) === "ただの文の答え（録ってある）", "ほかの名札（書く役の文の答え＝この読みでは読めない）は今まで通り stub に選ぶ");
  const r915 = await probe("q915", "brain_full");
  ok(r915.headers.get("x-llm-cassette-stub") === "1" && (await r915.text()).includes("message_start"), "読めるかが分からない形（JSON でない）は今まで通り stub に選ぶ");
  ok(calls === callsBefore8 && s8.total.missed === 7 && s8.total.real === 0, "probe は本当に呼ばない・stub と止めた1回は今まで通り missed に数える");
  rmSync(dir2, { recursive: true, force: true });

  // ─── 読みの正本の置き場（循環しない・brain-core は名前だけ・写しが無い）───
  const root = join(__dirname, "..", "..", "..");
  const read = (p: string) => readFileSync(join(root, p), "utf8");
  const core = read("app/lib/brain-core.ts"), cas = read("scripts/lib/llm-cassette.ts"), cpf = read("app/lib/checkpoint-format.ts"), brf = read("app/lib/brain-read-first.ts");
  ok(core.includes("const tryParseBrainJson = parseBrainJsonText;") && !core.includes("const tryParseBrainJson = (text"), "brain-core の読みは正本の名前だけ");
  ok(/import \{[^}]*\bparseBrainJsonText\b[^}]*\} from "@\/app\/lib\/checkpoint-format";/.test(core), "brain-core は正本を import");
  ok(core.includes('[LLM_ACTION_HEADER]: isFreshLayer ? "brain_fresh" : "brain_full"') && core.includes('[LLM_ACTION_HEADER]: "brain_fresh_claude"'), "BRAIN_JSON_ACTIONS＝brain-core の callBrain の名札（brain_fresh／brain_full）と取り直しの名札（brain_fresh_claude）");
  ok(cas.includes('import * as checkpointFormat from "../../app/lib/checkpoint-format";') && !/escapeControlCharsInStrings|repairJsonLoose|lastIndexOf\("\}"\)/.test(cas), "録音の側に読みの写しが無い（正本を入れ物ごと読む）");
  ok(!/^import /m.test(cpf), "checkpoint-format は import が無い＝録音と brain-core から読んでも循環しない");
  ok(/export function parseBrainJsonObject\(text: string\): Record<string, unknown> \| null \{\s*return parseBrainJsonText\(text\);\s*\}/.test(brf), "brain-read-first の写しも正本そのもの");

  rmSync(dir, { recursive: true, force: true });
  console.log(`cassette-layer1-readable: ${pass} pass / ${fail} fail`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; });
