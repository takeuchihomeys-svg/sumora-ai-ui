// npx tsx scripts/lib/__tests__/cassette-embed-live.test.ts — 下ごしらえで埋め込みだけ本当に呼ぶ（#1698 (a)・2026-12-27 作業員W2・統括役 12/27 10:4x の決め）
//   一時の置き場だけ・本物の API も DB も使わない（宛先は偽の inner が全部受ける）。守りの試験は統括役の ⑥: end=emb で止まらない・上限で止まる・埋め込み以外は本当に呼ばない
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  makeCassetteFetch, setCassetteTag, cassetteCallsOf, flushCassette, embedLiveOn, embedLiveMax, isEmbeddingUrl, embedInputUnmaskedWhy, embedLiveSkipOf,
  EMBED_LIVE_MAX_DEFAULT, type CassetteStats, type CassetteMode, type CallRef,
} from "../llm-cassette";
import { nearPrepEnv, jobNearPrepEnv, readPrepOutcome, jobPrepLine, prepSideLine, addEmbedLive, embedLiveText } from "../exam-near-prep";
import { maskForEmbedding } from "../../../app/lib/pii-mask";

let n = 0;
const t = async (name: string, f: () => void | Promise<void>) => { await f(); n++; console.log(`ok ${name}`); };

/** 試しごとに空の置き場（近い録音の stub が前の試しの録音を拾わないように。本番の置き場は多すぎて近い録音を探さない＝空と同じに止まる） */
const freshDir = () => mkdtempSync(join(tmpdir(), "cassette-embed-live-"));
const newStats = (mode: CassetteMode, dir: string): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
const PREP_ENV = { LLM_CASSETTE_PROBE_RECORD: "off", LLM_CASSETTE_EMBED_LIVE: "on" } as Record<string, string | undefined>;
const EMB_URL = "https://api.openai.com/v1/embeddings";
const embReq = (input: string | string[]) => ({ method: "POST", headers: { "content-type": "application/json", authorization: "Bearer sk-test" }, body: JSON.stringify({ model: "text-embedding-3-small", input }) });

/** 偽の宛先（全部ここで受ける＝外に出ない）。呼ばれた宛先を控える */
const seen: string[] = [];
const inner = async (i: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const u = new URL(typeof i === "string" ? i : i instanceof URL ? i.toString() : (i as Request).url);
  const method = (init?.method ?? "GET").toUpperCase();
  seen.push(`${method} ${u.host}${u.pathname}`);
  if (u.hostname === "api.openai.com" && u.pathname === "/v1/embeddings") {
    const b = JSON.parse(String(init?.body ?? "{}")) as { input?: string | string[] };
    const xs = Array.isArray(b.input) ? b.input : [b.input ?? ""];
    return new Response(JSON.stringify({ object: "list", model: "text-embedding-3-small", data: xs.map((x, index) => ({ index, embedding: [x.length / 100, 0.2, 0.3] })), usage: { prompt_tokens: 50_000, total_tokens: 50_000 } }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.port === "9" && u.pathname === "/rest/v1/embedding_cache") return method === "GET" ? new Response("[]", { status: 200, headers: { "content-type": "application/json" } }) : new Response("", { status: 201 });
  return new Response(JSON.stringify({ choices: [{ message: { content: "本当に呼んだ" } }], content: [{ type: "text", text: "本当に呼んだ" }] }), { status: 200, headers: { "content-type": "application/json" } });
};
const wrap = (mode: CassetteMode, env: Record<string, string | undefined>, dir: string, logs: string[] = []) =>
  makeCassetteFetch(inner, { mode, dir, stats: newStats(mode, dir), env, log: (s) => logs.push(s), envFp: "", transportFp: "" });
const callsOf = (problem: string): CallRef[] => cassetteCallsOf(problem, "1");

(async () => {
  await t("スイッチ: on だけ・上限の既定 20・0 は呼ばない・読めない値は既定", () => {
    assert.equal(embedLiveOn({}), false); assert.equal(embedLiveOn({ LLM_CASSETTE_EMBED_LIVE: " ON " }), true); assert.equal(embedLiveOn({ LLM_CASSETTE_EMBED_LIVE: "1" }), false);
    assert.equal(EMBED_LIVE_MAX_DEFAULT, 20); assert.equal(embedLiveMax({}), 20); assert.equal(embedLiveMax({ LLM_CASSETTE_EMBED_LIVE_MAX: "5" }), 5); assert.equal(embedLiveMax({ LLM_CASSETTE_EMBED_LIVE_MAX: "0" }), 0);
    for (const bad of ["", " ", "x", "-1", "2.5"]) assert.equal(embedLiveMax({ LLM_CASSETTE_EMBED_LIVE_MAX: bad }), 20, `「${bad}」は既定`);
  });
  await t("宛先: api.openai.com の /v1/embeddings だけ（chat・responses・ほかの宛先・似た名前は違う）", () => {
    assert.equal(isEmbeddingUrl(new URL(EMB_URL)), true);
    for (const s of ["https://api.openai.com/v1/chat/completions", "https://api.openai.com/v1/responses", "https://api.anthropic.com/v1/messages", "https://api.deepseek.com/v1/chat/completions",
      "https://api.openai.com.evil.example/v1/embeddings", "https://x.api.openai.com/v1/embeddings", "https://api.openai.com/v1/embeddings/x"]) assert.equal(isEmbeddingUrl(new URL(s)), false, s);
    assert.equal(isEmbeddingUrl(null), false);
  });
  await t("④ 伏せた文だけ: もう一度伏せても変わらない文だけ通す（電話・メール・素の部屋番号・読めない形は止める）", () => {
    const phone = "連絡先は 090-1234-5678 です", mail = "メール test.user@example.com へ";
    assert.notEqual(maskForEmbedding(phone), phone, "前提: 伏せる関数は電話を伏せる"); assert.notEqual(maskForEmbedding(mail), mail, "前提: メールも");
    assert.equal(embedInputUnmaskedWhy(JSON.stringify({ input: maskForEmbedding(phone) })), null, "伏せた後の文は通す");
    assert.equal(embedInputUnmaskedWhy(JSON.stringify({ input: [maskForEmbedding(mail), "お客様: 内覧の日を決めたい"] })), null, "並びも全部見る");
    assert.match(String(embedInputUnmaskedWhy(JSON.stringify({ input: phone }))), /伏せる関数を通っていない文 1\/1/);
    assert.match(String(embedInputUnmaskedWhy(JSON.stringify({ input: ["お客様: 内覧", mail] }))), /1\/2/);
    assert.match(String(embedInputUnmaskedWhy(JSON.stringify({ input: "大正405の部屋" }))), /通っていない/, "素の部屋番号も（maskForEmbedding の線）");
    assert.ok(embedInputUnmaskedWhy("{not json"), "読めない本文は止める"); assert.ok(embedInputUnmaskedWhy(JSON.stringify({ model: "x" })), "input が無い");
    assert.ok(embedInputUnmaskedWhy(JSON.stringify({ input: [] })), "空の並び"); assert.ok(embedInputUnmaskedWhy(JSON.stringify({ input: [[1, 2, 3]] })), "文字でない（トークンの並び）");
    assert.ok(embedInputUnmaskedWhy(null), "本文なし");
  });
  await t("決め（純関数）: 伏せていない文が先・次に1問の上限・上限 0 は最初から止める", () => {
    const ok = JSON.stringify({ input: "お客様: 内覧" }), bad = JSON.stringify({ input: "090-1234-5678" });
    assert.equal(embedLiveSkipOf({ used: 0, max: 20, body: ok }), null);
    assert.equal(embedLiveSkipOf({ used: 19, max: 20, body: ok }), null);
    assert.equal(embedLiveSkipOf({ used: 20, max: 20, body: ok })?.kind, "cap");
    assert.equal(embedLiveSkipOf({ used: 0, max: 0, body: ok })?.kind, "cap");
    assert.equal(embedLiveSkipOf({ used: 0, max: 20, body: bad })?.kind, "unmasked", "上限の内でも伏せていない文は呼ばない");
    assert.equal(embedLiveSkipOf({ used: 99, max: 20, body: bad })?.kind, "unmasked", "両方なら伏せていない方を出す");
  });
  await t("① 下ごしらえの形（probe・録らない・EMBED_LIVE=on）: 録音の無い埋め込みは本当に呼ぶ＝400 にならない・控えに live と額・録音に録る→次は再生", async () => {
    const d = freshDir();
    setCassetteTag({ problem: "qE1", rep: "1" });
    seen.length = 0;
    const r = await wrap("probe", PREP_ENV, d)(EMB_URL, embReq("お客様: 内覧の日を決めたい（場面: 内覧の調整）"));
    assert.equal(r.status, 200); assert.notEqual(r.headers.get("x-llm-cassette"), "miss");
    const j = await r.json() as { data: Array<{ embedding: number[] }> };
    assert.equal(j.data[0].embedding.length, 3, "ベクトルが返る（generateEmbedding が null にならない）");
    assert.deepEqual(seen, ["POST api.openai.com/v1/embeddings"], "宛先は埋め込みの1回だけ");
    await flushCassette();
    const c = callsOf("qE1");
    assert.equal(c.length, 1); assert.equal(c[0].src, "record"); assert.equal(c[0].live, "embed"); assert.ok((c[0].usd ?? 0) > 0, `額が残る（${c[0].usd}）`); assert.equal(c[0].liveSkip, undefined);
    // 同じ文の次の下ごしらえ（新しい包み＝次の回）は録音を返す＝呼ばない
    setCassetteTag({ problem: "qE1", rep: "1" });
    seen.length = 0;
    const r2 = await wrap("probe", PREP_ENV, d)(EMB_URL, embReq("お客様: 内覧の日を決めたい（場面: 内覧の調整）"));
    assert.equal(r2.status, 200); assert.equal(r2.headers.get("x-llm-cassette"), "replay"); assert.deepEqual(seen, [], "再生＝呼ばない");
    assert.equal(callsOf("qE1")[0].src, "replay"); assert.equal(callsOf("qE1")[0].live, undefined, "再生は live の数に入らない");
  });
  await t("今まで（EMBED_LIVE なし）: 録音の無い埋め込みは止める（400）＝generateEmbedding が null＝近い番の意見が end=emb で終わっていた形", async () => {
    setCassetteTag({ problem: "qE2", rep: "1" });
    seen.length = 0;
    const logs: string[] = [];
    const r = await wrap("probe", { LLM_CASSETTE_PROBE_RECORD: "off" }, freshDir(), logs)(EMB_URL, embReq("お客様: 別の問題の状況の文（今までの形）"));
    assert.equal(r.status, 400); assert.equal(r.headers.get("x-llm-cassette"), "miss"); assert.deepEqual(seen, [], "呼ばない");
    assert.equal(callsOf("qE2")[0].src, "miss"); assert.equal(callsOf("qE2")[0].liveSkip, undefined, "EMBED_LIVE を入れていない回は訳を足さない");
  });
  await t("① 埋め込み以外は本当に呼ばない（EMBED_LIVE=on でも Claude・DeepSeek・OpenAI の chat／responses は今まで通り止める）", async () => {
    setCassetteTag({ problem: "qE3", rep: "1" });
    seen.length = 0;
    const f = wrap("probe", PREP_ENV, freshDir());
    const reqs: Array<[string, RequestInit]> = [
      ["https://api.anthropic.com/v1/messages", { method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": "brain_full" }, body: JSON.stringify({ model: "claude-sonnet-5", messages: [{ role: "user", content: "お客様: 埋め込みでない" }] }) }],
      ["https://api.deepseek.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "deepseek-v4-pro", messages: [{ role: "user", content: "お客様: 埋め込みでない2" }] }) }],
      ["https://api.openai.com/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json", "x-sumora-llm-action": "brain_full" }, body: JSON.stringify({ model: "gpt-6.2-sol", messages: [{ role: "user", content: "お客様: 埋め込みでない3" }] }) }],
      ["https://api.openai.com/v1/responses", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "gpt-6.2-sol", input: "お客様: 埋め込みでない4" }) }],
    ];
    for (const [u, init] of reqs) { const r = await f(u, init); assert.equal(r.status, 400, u); assert.equal(r.headers.get("x-llm-cassette"), "miss", u); }
    assert.deepEqual(seen, [], "inner に1回も届かない");
    const c = callsOf("qE3");
    assert.equal(c.length, 4); assert.ok(c.every((x) => x.src === "miss" && x.live === undefined && x.liveSkip === undefined), JSON.stringify(c.map((x) => x.src)));
  });
  await t("② 1問の上限: 3回で4回目は呼ばずに止める（控えに cap・訳を出す）・別の問題は別に数える", async () => {
    const logs: string[] = [];
    const f = wrap("probe", { ...PREP_ENV, LLM_CASSETTE_EMBED_LIVE_MAX: "3" }, freshDir(), logs);
    setCassetteTag({ problem: "qE4", rep: "1" });
    seen.length = 0;
    for (let i = 1; i <= 3; i++) assert.equal((await f(EMB_URL, embReq(`お客様: 上限の試しの文 ${"あ".repeat(i)}`))).status, 200, `${i}回目`);
    const r4 = await f(EMB_URL, embReq("お客様: 上限の試しの文 4回目"));
    assert.equal(r4.status, 400, "4回目は止める"); assert.equal(seen.length, 3, "inner は3回だけ");
    assert.ok(logs.some((l) => /埋め込みを本当に呼ばない（1問の上限 3回に届いた/.test(l) && /qE4/.test(l)), logs.join("\n"));
    setCassetteTag({ problem: "qE5", rep: "1" });
    assert.equal((await f(EMB_URL, embReq("お客様: 別の問題の1回目"))).status, 200, "別の問題は別に数える"); assert.equal(seen.length, 4);
    await flushCassette();
    const c = callsOf("qE4");
    assert.deepEqual(c.map((x) => `${x.src}:${x.live ?? ""}:${x.liveSkip ?? ""}`), ["record:embed:", "record:embed:", "record:embed:", "miss::cap"]);
    const e = addEmbedLive({ calls: 0, usd: 0, capped: 0, unmasked: 0 }, c);
    assert.equal(e.calls, 3); assert.equal(e.capped, 1); assert.ok(e.usd > 0);
  });
  await t("④ 伏せていない文は呼ばない（控えに unmasked）・上限 0 は1回も呼ばない", async () => {
    setCassetteTag({ problem: "qE6", rep: "1" });
    seen.length = 0;
    const d = freshDir();
    const r = await wrap("probe", PREP_ENV, d)(EMB_URL, embReq("連絡先は 090-1234-5678 です"));
    assert.equal(r.status, 400); assert.deepEqual(seen, []);
    assert.equal(callsOf("qE6")[0].liveSkip, "unmasked");
    setCassetteTag({ problem: "qE7", rep: "1" });
    const r0 = await wrap("probe", { ...PREP_ENV, LLM_CASSETTE_EMBED_LIVE_MAX: "0" }, d)(EMB_URL, embReq("お客様: 上限 0"));
    assert.equal(r0.status, 400); assert.deepEqual(seen, []); assert.equal(callsOf("qE7")[0].liveSkip, "cap");
  });
  await t("近い録音の stub（別の文の埋め込み）を埋め込みに返さない（EMBED_LIVE の時）・今までの形は stub を返しうる", async () => {
    // 同じ問題に別の文の埋め込みの録音を1つ置く（record）
    const d = freshDir();
    setCassetteTag({ problem: "qE8", rep: "1" });
    assert.equal((await wrap("record", {}, d)(EMB_URL, embReq("お客様: 録ってある別の文"))).status, 200);
    await flushCassette();
    setCassetteTag({ problem: "qE8", rep: "1" });
    seen.length = 0;
    const old = await wrap("probe", { LLM_CASSETTE_PROBE_RECORD: "off" }, d)(EMB_URL, embReq("お客様: 録っていない文"));
    assert.equal(old.headers.get("x-llm-cassette-stub"), "1", "今までの形: 別の文の埋め込みを stub に返す（頼みのベクトルが別の文の物になる）");
    setCassetteTag({ problem: "qE8", rep: "1" });
    const capped = await wrap("probe", { ...PREP_ENV, LLM_CASSETTE_EMBED_LIVE_MAX: "0" }, d)(EMB_URL, embReq("お客様: 録っていない文"));
    assert.equal(capped.status, 400, "上限で止めた時も stub は返さない"); assert.equal(capped.headers.get("x-llm-cassette-stub"), null);
    assert.deepEqual(seen, []);
    const live = await wrap("probe", PREP_ENV, d)(EMB_URL, embReq("お客様: 録っていない文"));
    assert.equal(live.status, 200); assert.equal(live.headers.get("x-llm-cassette-stub"), null); assert.deepEqual(seen, ["POST api.openai.com/v1/embeddings"], "その文を本当に呼ぶ");
  });
  await t("効く所だけ: strict は API 0回のまま・probe の録る回（PROBE_RECORD=on）と record は今まで通り（live の印なし）", async () => {
    const d = freshDir();
    setCassetteTag({ problem: "qE9", rep: "1" });
    seen.length = 0;
    assert.equal((await wrap("strict", PREP_ENV, d)(EMB_URL, embReq("お客様: strict の文"))).status, 400); assert.deepEqual(seen, [], "strict は呼ばない");
    assert.equal((await wrap("probe", { ...PREP_ENV, LLM_CASSETTE_PROBE_RECORD: "on" }, d)(EMB_URL, embReq("お客様: probe で録る回の文"))).status, 200);
    assert.equal((await wrap("record", PREP_ENV, d)(EMB_URL, embReq("お客様: record の文"))).status, 200);
    await flushCassette();
    const c = callsOf("qE9");
    assert.deepEqual(c.map((x) => `${x.src}:${x.live ?? ""}`), ["miss:", "record:", "record:"], "録る回は今までの record の形");
  });
  await t("⑥ end=emb で止まらない: 下ごしらえの包みの下で generateEmbedding がベクトルを返す（今までは null）・書くのは今の embedding_cache の upsert だけ", async () => {
    // 偽の宛先だけを使う（本物の鍵・DB は読まない）。supabase-server は呼ぶ時に globalThis.fetch を引く
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9"; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon"; process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";
    process.env.OPENAI_API_KEY = "sk-test-dummy"; delete process.env.REPLAY_FLOOR_FILE;
    const g = globalThis as unknown as { fetch: typeof fetch };
    const orig = g.fetch;
    try {
      const { generateEmbedding } = await import("../../../app/lib/knowledge-utils");
      setCassetteTag({ problem: "qE10", rep: "1" });
      const d = freshDir();
      g.fetch = wrap("probe", { LLM_CASSETTE_PROBE_RECORD: "off" }, d) as unknown as typeof fetch;
      seen.length = 0;
      assert.equal(await generateEmbedding("お客様: 今までの形の状況の文"), null, "今まで: 下ごしらえで null（＝end=emb）");
      assert.ok(!seen.some((s) => /embeddings/.test(s)), "今まで: 埋め込みは呼ばない");
      g.fetch = wrap("probe", PREP_ENV, d) as unknown as typeof fetch;
      seen.length = 0;
      const v = await generateEmbedding("お客様: 下ごしらえの状況の文 連絡は 090-1234-5678");
      assert.ok(Array.isArray(v) && v.length === 3, "下ごしらえの形: ベクトルが返る（近い番の意見は RPC へ進む）");
      await new Promise((r) => setTimeout(r, 50)); // upsert は fire-and-forget
      assert.deepEqual(seen, ["GET 127.0.0.1:9/rest/v1/embedding_cache", "POST api.openai.com/v1/embeddings", "POST 127.0.0.1:9/rest/v1/embedding_cache"],
        "⑤ 読む→埋め込み→今の upsert だけ（新しい書き先なし）・電話番号は呼び元が伏せて渡す");
      await flushCassette();
      assert.equal(callsOf("qE10").filter((c) => c.live === "embed").length, 1);
    } finally { g.fetch = orig; }
    // 近い番の意見の道: generateEmbedding が null の時だけ end=emb・返れば match_conductor_focus の RPC へ（形がこの順のままか）
    const src = readFileSync("app/lib/conductor-near-opinion-server.ts", "utf8").replace(/\r\n/g, "\n");
    const a = src.indexOf("const emb = await generateEmbedding(situationV2);"), b = src.indexOf('if (!emb) { markNearOpinionEnd(trace, "emb"); return null; }'), c = src.indexOf('sb.rpc("match_conductor_focus"');
    assert.ok(a > 0 && b > a && c > b, `近い番の意見の順（埋め込み→end=emb→RPC）: ${a}/${b}/${c}`);
  });
  await t("下ごしらえの env: EMBED_LIVE=on を足す・probe と録らないは今まで通り・依頼の下ごしらえも同じ・元の env は変えない", () => {
    const base = { FOO: "1", LLM_CASSETTE_EMBED_LIVE: "off" };
    const e = nearPrepEnv(base, { stopFile: "/tmp/s" });
    assert.equal(e.LLM_CASSETTE_EMBED_LIVE, "on"); assert.equal(e.LLM_CASSETTE, "probe"); assert.equal(e.LLM_CASSETTE_PROBE_RECORD, "off"); assert.equal(e.LLM_CASSETTE_EMBED_LIVE_MAX, undefined, "上限は既定 20（env で替えない）");
    assert.equal(jobNearPrepEnv(base, { stopFile: "/tmp/s" }).LLM_CASSETTE_EMBED_LIVE, "on");
    assert.equal(base.LLM_CASSETTE_EMBED_LIVE, "off", "元の env はそのまま");
  });
  await t("入れる所は下ごしらえだけ（構造）: LLM_CASSETTE_EMBED_LIVE を on にするコードは exam-near-prep.ts の1か所・読むのは llm-cassette.ts だけ", () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (f === "node_modules" || f === "__tests__" || f === "results" || f.startsWith(".")) continue; const s = statSync(p); if (s.isDirectory()) walk(p); else if (/\.(ts|tsx|js|mjs|cjs|sh)$/.test(f)) files.push(p); } };
    for (const d of ["scripts", "app"]) walk(d);
    const norm = (p: string) => p.replace(/\\/g, "/");
    const SET_RE = /LLM_CASSETTE_EMBED_LIVE\s*:\s*["'`]on["'`]|\.LLM_CASSETTE_EMBED_LIVE\s*=(?!=)|\[\s*["'`]LLM_CASSETTE_EMBED_LIVE["'`]\s*\]\s*=(?!=)/g;
    const setters = files.map((p) => [norm(p), (readFileSync(p, "utf8").match(SET_RE) ?? []).length] as const).filter(([, k]) => k > 0);
    assert.deepEqual(setters, [["scripts/lib/exam-near-prep.ts", 1]], "on にするのは nearPrepEnv の1か所だけ");
    const readers = files.filter((p) => /env\.LLM_CASSETTE_EMBED_LIVE\b/.test(readFileSync(p, "utf8"))).map(norm).sort();
    assert.deepEqual(readers, ["scripts/lib/llm-cassette.ts"], "読むのは録音の包みだけ");
    const one = new RegExp(SET_RE.source); // 自己点検（悪い入力を見分けるか）
    assert.ok(one.test('const e = { ...base, LLM_CASSETTE_EMBED_LIVE: "on" };') && one.test("env.LLM_CASSETTE_EMBED_LIVE = 'on';") && one.test('env["LLM_CASSETTE_EMBED_LIVE"] = "on";'), "入れる書き方を拾う");
    assert.ok(!one.test("// LLM_CASSETTE_EMBED_LIVE=on（下ごしらえだけ）") && !one.test('if (env.LLM_CASSETTE_EMBED_LIVE === "on")') && !one.test('env["LLM_CASSETTE_EMBED_LIVE"] === "on"'), "説明の文・比べは拾わない");
  });
  await t("③ 下ごしらえの行: 結果の行の llmCalls から呼んだ数・額・止めた数を数えて行の終わりに足す・無い時は今までの行のまま", () => {
    const rd = join(freshDir(), "results"); mkdirSync(rd, { recursive: true });
    const rows = [
      { id: "q1", rep: 1, error: "cassette_miss", llmCalls: [{ src: "record", live: "embed", usd: 0.00001 }, { src: "record", live: "embed", usd: 0.00002 }, { src: "miss", liveSkip: "cap" }] },
      { id: "q2", rep: 1, error: "cassette_miss", llmCalls: [{ src: "miss", liveSkip: "unmasked" }, { src: "miss" }, { src: "replay" }] },
      { id: "q3", rep: 1, error: "x" },
    ];
    writeFileSync(join(rd, "lb-prep.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n{途中の行");
    const o = readPrepOutcome(rd, "lb-prep");
    assert.equal(o.rows, 3); assert.deepEqual({ ...o.embed, usd: Number(o.embed?.usd.toFixed(5)) }, { calls: 2, usd: 0.00003, capped: 1, unmasked: 1 });
    const line = jobPrepLine(o, { secs: 5, code: 1, timedOut: false, asked: 3, label: "lb-prep" });
    assert.match(line, /・費用 読めない・埋め込みだけ本当に呼んだ 2回 \$0\.0000・1問の上限で呼ばなかった 1回・伏せる関数を通っていない文で呼ばなかった 1回$/);
    assert.match(prepSideLine("main", o, { secs: 5, code: 0, timedOut: false, asked: 3 }), /埋め込みだけ本当に呼んだ 2回/);
    writeFileSync(join(rd, "lb2-prep.jsonl"), JSON.stringify({ id: "q1", rep: 1, llmCalls: [{ src: "miss" }] }) + "\n");
    const o2 = readPrepOutcome(rd, "lb2-prep");
    assert.equal(o2.embed, undefined, "呼んでいない回は embed を付けない"); assert.equal(embedLiveText(o2.embed), "");
    assert.match(jobPrepLine(o2, { secs: 1, code: 0, timedOut: false, asked: 1, label: "x" }), /・費用 読めない$/, "今までの行の終わりのまま");
    assert.equal(addEmbedLive({ calls: 0, usd: 0, capped: 0, unmasked: 0 }, "壊れた形").calls, 0, "配列でない控えは数えない");
    assert.equal(addEmbedLive({ calls: 0, usd: 0, capped: 0, unmasked: 0 }, [null, 3, { live: "embed", usd: "x" }]).calls, 1, "額が読めない物は額を足さない");
  });
  console.log(`\n${n} 件 ok`);
})().catch((e) => { console.error(e); process.exit(1); });
