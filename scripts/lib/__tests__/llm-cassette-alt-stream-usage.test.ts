// 2026-12-29 作業員W2（#2037 (B)）: 別クラウドの1文字ずつの形の入力（命中・新規）を、録音の「新しく呼んだ $」に入れる
// 実行: npx tsx scripts/lib/__tests__/llm-cassette-alt-stream-usage.test.ts（自己完結・--env-file を付けない・LLM も DB も呼ばない＝fetch は全部差し替え）
//   実物の形: 12/27 の17回（nfe1227・nlc1227・n1933 の組）は、道具÷記録が 0.23〜0.82倍（少なめ＝上限が効かない）。
//   17回とも「記録−録音」が記録の reply_generate（gpt-6.2-sol の流す答え）の額の 92〜99%＝録音は返る SSE の出力だけを数え、入力を数えていなかった
//   （alt が返す Anthropic の SSE は message_start の入力が 0・message_delta は出力だけ）。
//   直し: alt が返した Response に読み口（altStreamUsageOf＝記録と同じ数え）を添え、録音はそれで足す。SSE の中身は1字も変えない
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as alt from "../../../app/lib/llm-alt-provider";
import { makeCassetteFetch, flushCassette, withAltStreamUsage, type CassetteStats, type CassetteMode, type CassetteUsage } from "../llm-cassette";
import { altUsageUsd } from "../../../app/lib/llm-price";
import { realNow } from "../exam-clock";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log(`✓ ${name}`); } else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const MISS = 20_000, HIT = 5_000, OUT = 400; // 書き手の流す答えの形（入力が大きく出力が小さい）
const enc = new TextEncoder();
const sseBody = (text: string) => new ReadableStream<Uint8Array>({
  start(c) {
    c.enqueue(enc.encode(": keep-alive\n\n"));
    for (const ch of [text.slice(0, 2), text.slice(2)]) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: ch } }] })}\n\n`));
    c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }], usage: { completion_tokens: OUT, prompt_cache_hit_tokens: HIT, prompt_cache_miss_tokens: MISS } })}\n\n`));
    c.enqueue(enc.encode("data: [DONE]\n\n"));
    c.close();
  },
});
const calls = { deepseek: 0, other: 0 };
const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
  if (url.includes("api.deepseek.com")) {
    calls.deepseek++;
    const stream = JSON.parse(String(init?.body ?? "{}")).stream === true;
    if (!stream) return new Response(JSON.stringify({ id: "ds-json", model: "deepseek-v4-pro", choices: [{ message: { content: "DS" }, finish_reason: "stop" }], usage: { prompt_cache_hit_tokens: HIT, prompt_cache_miss_tokens: MISS, prompt_tokens: MISS + HIT, completion_tokens: OUT } }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(sseBody("DSの返信です"), { status: 200, headers: { "content-type": "text/event-stream" } });
  }
  // 2027-01-01 統括役（#2197 ②）: DB の読み（段の表など・/rest/v1/）は LLM の呼び出しでない＝数えずに空の表を返す
  //   （偽の DB の宛先がある回だけ段の表の読みが走り、前は other に数えて「alt は DeepSeek に送った」が落ちていた）
  if (/\/rest\/v1\//.test(url)) return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  calls.other++;
  return new Response(JSON.stringify({ content: [{ type: "text", text: "Claude" }], usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
}) as typeof fetch;

const dir = mkdtempSync(join(tmpdir(), "cassette-alt-stream-"));
const newStats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
const quiet = () => {};
const req = (stream: boolean, content = "お客様: 別のお部屋も見てみたいです") => ({
  method: "POST",
  headers: { "content-type": "application/json", "x-sumora-llm-action": "reply_generate" },
  body: JSON.stringify({ model: "claude-sonnet-5", max_tokens: 50, stream, system: "ハードゲート: テスト", messages: [{ role: "user", content }] }),
});
const URL_A = "https://api.anthropic.com/v1/messages";
type Ev = { type?: string; message?: { usage?: Record<string, number>; model?: string }; usage?: Record<string, number> };
const eventsOf = (sse: string): Ev[] => sse.split("\n").filter((l) => l.startsWith("data:")).flatMap((l) => { try { return [JSON.parse(l.slice(5).trim()) as Ev]; } catch { return []; } });
const entryFiles = (): string[] => {
  const out: string[] = [];
  for (const d of readdirSync(dir)) { const p = join(dir, d); if (!statSync(p).isDirectory() || d.startsWith("_")) continue; for (const f of readdirSync(p)) if (f.endsWith(".json")) out.push(join(p, f)); }
  return out;
};
const priceNow = (u: { input_uncached: number; cache_read: number; output_tokens: number }) => altUsageUsd({ model: "deepseek-v4-pro", ...u, created_at: new Date(realNow()).toISOString() });

(async () => {
  setTimeout(() => { console.error("✗ 全体の時間切れ（どこかで止まった）"); process.exit(1); }, 60_000).unref();

  // ── 純関数（withAltStreamUsage） ──
  const base: CassetteUsage = { model: "m", input_uncached: 0, cache_read: 0, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 7 };
  ok("読み口なし（null・undefined）は元のまま", withAltStreamUsage(base, null) === base && withAltStreamUsage(base, undefined) === base);
  const m1 = withAltStreamUsage(base, { input_tokens: 100, cache_read_input_tokens: 30, output_tokens: 5 });
  ok("入力は新規・命中を別々に足す（出力は大きい方）", m1.input_uncached === 100 && m1.cache_read === 30 && m1.output_tokens === 7 && m1.model === "m", JSON.stringify(m1));
  const m2 = withAltStreamUsage(base, { input_tokens: Number.NaN, cache_read_input_tokens: "9" as unknown as number, output_tokens: Infinity });
  ok("悪い値（NaN・文字・無限）は数えない", m2.input_uncached === 0 && m2.cache_read === 0 && m2.output_tokens === 7, JSON.stringify(m2));
  ok("元の数えは書き換えない（新しい物を返す）", base.input_uncached === 0 && m1 !== base);
  ok("alt の物でない Response は読み口なし", alt.altStreamUsageOf(new Response("x")) === null);

  // ── alt を実際に入れ、その外に録音を入れる（試験の並び: 記録 → alt → 録音） ──
  globalThis.fetch = stub;
  alt.installAltProvider({ LLM_ALT_PROVIDER: "deepseek", LLM_ALT_ACTIONS: "reply_generate", DEEPSEEK_API_KEY: "dummy", LLM_ALT_FALLBACK: "off", DEEPSEEK_FIRST_TOKEN_MS: "3000", DEEPSEEK_TIMEOUT_MS: "10000" });
  const altFetch = globalThis.fetch;

  // 録音の外で alt を直に呼んだ時の SSE（比べの元）
  const direct = await altFetch(URL_A, req(true, "比べの元の問い"));
  const directText = await direct.text();
  ok("下ごしらえ: alt は DeepSeek に送った", calls.deepseek === 1 && calls.other === 0, JSON.stringify(calls));
  const dEv = eventsOf(directText);
  const dStart = dEv.find((e) => e.type === "message_start"), dDelta = dEv.find((e) => e.type === "message_delta");
  ok("★ SSE の中身は今まで通り（message_start の入力は 0・message_delta は出力だけ）",
    dStart?.message?.usage?.input_tokens === 0 && dStart?.message?.usage?.cache_read_input_tokens === 0 && JSON.stringify(Object.keys(dDelta?.usage ?? {})) === JSON.stringify(["output_tokens"]) && dDelta?.usage?.output_tokens === OUT,
    JSON.stringify({ start: dStart?.message?.usage, delta: dDelta?.usage }));
  ok("読み口: 読み切った後は記録と同じ数え（入力は命中を除く）", JSON.stringify(alt.altStreamUsageOf(direct)) === JSON.stringify({ input_tokens: MISS, output_tokens: OUT, cache_read_input_tokens: HIT }), JSON.stringify(alt.altStreamUsageOf(direct)));

  const full = priceNow({ input_uncached: MISS, cache_read: HIT, output_tokens: OUT });
  const outOnly = priceNow({ input_uncached: 0, cache_read: 0, output_tokens: OUT });
  ok("下ごしらえ: 全部の額と出力だけの額は違う", full > outOnly * 3, `${full} ${outOnly}`);

  // ① 録る: 1文字ずつの形
  const sRec = newStats("record");
  const fRec = makeCassetteFetch(altFetch, { mode: "record", dir, stats: sRec, env: {}, log: quiet, transportFp: "" });
  const r1 = await fRec(URL_A, req(true));
  const t1 = await r1.text();
  await flushCassette();
  ok("録った: 本当に呼んだのは1回", calls.deepseek === 2 && sRec.total.real === 1, `deepseek=${calls.deepseek} real=${sRec.total.real}`);
  ok("★ 新しく呼んだ $ に入力（新規・命中）が入る", Math.abs(sRec.total.realUsd - full) < 1e-9, `realUsd=${sRec.total.realUsd} 全部=${full} 出力だけ=${outOnly}`);
  ok("★ 出力だけの額ではない（旧の少なめ）", Math.abs(sRec.total.realUsd - outOnly) > 1e-9);
  ok("名札ごとの額も同じ（reply_generate）", Math.abs((sRec.byAction.get("reply_generate")?.realUsd ?? -1) - full) < 1e-9, JSON.stringify([...sRec.byAction.entries()]));
  ok("呼び出し側が受け取る SSE は録音の外と同じ形（入力 0・出力だけ）", (() => {
    const ev = eventsOf(t1); const s = ev.find((e) => e.type === "message_start"), d = ev.find((e) => e.type === "message_delta");
    const said = ev.filter((x) => x.type === "content_block_delta").map((x) => String((x as { delta?: { text?: unknown } }).delta?.text ?? "")).join("");
    return s?.message?.usage?.input_tokens === 0 && JSON.stringify(Object.keys(d?.usage ?? {})) === JSON.stringify(["output_tokens"]) && said === "DSの返信です";
  })());
  const files = entryFiles();
  const e = files.length === 1 ? JSON.parse(readFileSync(files[0], "utf8")) as { responses: Array<{ usage: CassetteUsage; usd: number; body: string }> } : null;
  ok("録音は1つ", files.length === 1, String(files.length));
  ok("録音の usage は入力つき・モデルは SSE から", !!e && e.responses[0].usage.input_uncached === MISS && e.responses[0].usage.cache_read === HIT && e.responses[0].usage.output_tokens === OUT && e.responses[0].usage.model === "deepseek-v4-pro", JSON.stringify(e?.responses[0]?.usage));
  ok("録音の usd も入力つきの額（再生の「呼んでいたら幾ら」に使う）", !!e && Math.abs(e.responses[0].usd - full) < 1e-9, String(e?.responses[0]?.usd));
  ok("録音の本文は SSE のまま（中身は変えない）", !!e && e.responses[0].body === t1);

  // ② 再生: 呼ばない・呼んでいたら幾らは入力つき・返す SSE は録った物と1字も違わない
  const sRep = newStats("replay");
  const fRep = makeCassetteFetch(altFetch, { mode: "replay", dir, stats: sRep, env: {}, log: quiet, transportFp: "" });
  const r2 = await fRep(URL_A, req(true));
  const t2 = await r2.text();
  ok("再生: 呼ばない", calls.deepseek === 2 && sRep.total.replayed === 1 && sRep.total.real === 0, `deepseek=${calls.deepseek} replayed=${sRep.total.replayed}`);
  ok("再生: 呼んでいたら幾ら＝入力つきの額", Math.abs(sRep.total.replayUsd - full) < 1e-9, String(sRep.total.replayUsd));
  ok("再生: 返す SSE は録った物と同じ", t2 === t1);

  // ③ 読み切りの形は今まで通り（JSON の usage）＝1文字ずつと同じ額
  const sJ = newStats("record");
  const fJ = makeCassetteFetch(altFetch, { mode: "record", dir, stats: sJ, env: {}, log: quiet, transportFp: "" });
  const r3 = await fJ(URL_A, req(false));
  const j3 = await r3.json() as { usage?: { input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number } };
  await flushCassette();
  ok("読み切りの形: alt の読み口は無い（JSON に usage がある）", alt.altStreamUsageOf(r3) === null && j3.usage?.output_tokens === OUT, JSON.stringify(j3.usage));
  ok("★ 読み切りの形と1文字ずつの形で同じ額（同じ usage）", Math.abs(sJ.total.realUsd - full) < 1e-9, `${sJ.total.realUsd} ${full}`);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
