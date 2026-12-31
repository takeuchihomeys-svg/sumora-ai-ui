// app/lib/__tests__/llm-batch-mark.test.ts — #1790: Claude のバッチの印（request_id の batch:<id>）・半額・秒を直とバッチで混ぜない
// 実行: npx tsx app/lib/__tests__/llm-batch-mark.test.ts（自己完結・LLM も DB も使わない・作り物の値だけ。全 ok で exit 0）
//   形の確かめ: 本当の並び（記録の係＝外・バッチの包み＝内）で、バッチの答え・直に戻った答え・バッチに出さない呼び出しが別の印になり、
//   費用はバッチだけ半額・秒は道ごとに別の数（バッチを足しても直の数が変わらない）になること。悪い入力（印の似た文字・空・数でない秒）も止める
import { usageRequestIdOf, llmCallRouteOf, isBatchRequestId, llmSecondsByRoute, llmSecondsLine, CLAUDE_BATCH_HEADER, CLAUDE_BATCH_FALLBACK_HEADER, CLAUDE_BATCH_PRICE_FACTOR } from "../llm-batch-mark";
import { claudeUsageUsd, altUsageUsd } from "../llm-price";
import { wrapFetchWithLlmUsageRecorder, type LlmUsageRow } from "../llm-usage-recorder";
import { makeClaudeBatchFetch, markBatchFallback, type BatchStats } from "../../../scripts/lib/llm-claude-batch";

// 記録の係の歯止め（試験の型）と Sonnet の置き換えは呼んだ時に env を読む＝呼ぶ前に外す（本番と同じ素の道で確かめる）
delete process.env.LLM_TEST_MODE;
delete process.env.LLM_TEST_FINAL_CLAUDE;
delete process.env.CLAUDE_SONNET_MODEL;
delete process.env.CLAUDE_SONNET55_ACTIONS;

let okN = 0, ngN = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) okN++; else { ngN++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }
const H = (o: Record<string, string>) => new Headers(o);

(async () => {
  // ── 1. 答えの頭 → request_id ──
  ok("バッチの頭 → batch:<id>", usageRequestIdOf(H({ [CLAUDE_BATCH_HEADER]: "msgbatch_1" })) === "batch:msgbatch_1");
  ok("バッチの頭と request-id があればバッチが先", usageRequestIdOf(H({ [CLAUDE_BATCH_HEADER]: "b1", "request-id": "req_1" })) === "batch:b1");
  ok("直に戻った頭 → batchfb:<request-id>", usageRequestIdOf(H({ [CLAUDE_BATCH_FALLBACK_HEADER]: "1", "request-id": "req_9" })) === "batchfb:req_9");
  ok("直に戻った頭で request-id が無い → batchfb:-", usageRequestIdOf(H({ [CLAUDE_BATCH_FALLBACK_HEADER]: "1" })) === "batchfb:-");
  ok("頭が request-id だけ → 今まで通り", usageRequestIdOf(H({ "request-id": "req_1" })) === "req_1");
  ok("頭が何も無い → null（今まで通り）", usageRequestIdOf(H({})) === null);
  ok("悪い入力: バッチの頭が空白だけ → 印にしない", usageRequestIdOf(H({ [CLAUDE_BATCH_HEADER]: "  ", "request-id": "req_2" })) === "req_2");

  // ── 2. request_id → 道（分かれ道は4つ・どれか1つ）──
  const routes = (["req_1", "batch:b1", "batchfb:req_1", null, "", "  ", " batch:b2 ", "batch", "BATCH:b1", "batchx:1", "batchfb:-"] as Array<string | null>).map((x) => llmCallRouteOf(x));
  ok("道の読み", JSON.stringify(routes) === JSON.stringify(["direct", "batch", "batch_fallback", "unmarked", "unmarked", "unmarked", "batch", "direct", "direct", "direct", "batch_fallback"]), JSON.stringify(routes));
  ok("半額になるのはバッチだけ（直に戻った物・印の似た文字は違う）", isBatchRequestId("batch:b1") && !isBatchRequestId("batchfb:req_1") && !isBatchRequestId("batch") && !isBatchRequestId(null) && !isBatchRequestId("req_1"));

  // ── 3. 費用: 同じ使用量で、バッチの行だけ半額・ほかは今まで通り ──
  const u = { model: "claude-sonnet-5-5", input_uncached: 1000, cache_read: 5000, cache_write_5m: 2000, cache_write_1h: 0, cache_write: 2000, output_tokens: 300 };
  const full = claudeUsageUsd(u);
  ok("直（request_id なし）は今まで通り", full > 0 && Math.abs(full - (1000 * 2 + 2000 * 2.5 + 5000 * 0.2 + 300 * 10) / 1e6) < 1e-12, String(full));
  ok("バッチの行は半額", Math.abs(claudeUsageUsd({ ...u, request_id: "batch:b1" }) - full * CLAUDE_BATCH_PRICE_FACTOR) < 1e-12 && CLAUDE_BATCH_PRICE_FACTOR === 0.5);
  ok("直に戻った行・request-id の行・空の行は普通の単価", ["batchfb:req_1", "req_1", null, ""].every((rid) => Math.abs(claudeUsageUsd({ ...u, request_id: rid }) - full) < 1e-12));
  ok("Claude でない行は request_id に関わらず Claude の費用 0", claudeUsageUsd({ ...u, model: "deepseek-v4-pro", request_id: "batch:b1" }) === 0);
  ok("DeepSeek の費用（altUsageUsd）はバッチの印で変えない", altUsageUsd({ ...u, model: "deepseek-v4-pro", request_id: "batch:b1", created_at: "2026-12-26T00:00:00Z" }) === altUsageUsd({ ...u, model: "deepseek-v4-pro", created_at: "2026-12-26T00:00:00Z" }));

  // ── 4. 秒: 道ごとに別の数（混ぜた数を作らない）──
  const direct = [{ request_id: "req_a", duration_ms: 10_000 }, { request_id: "req_b", duration_ms: 12_000 }, { request_id: "req_c", duration_ms: 14_000 }];
  const batchRows = [{ request_id: "batch:b1", duration_ms: 80_000 }, { request_id: "batch:b1", duration_ms: 90_000 }];
  const s1 = llmSecondsByRoute(direct), s2 = llmSecondsByRoute([...direct, ...batchRows, { request_id: "batchfb:req_d", duration_ms: 1_200_000 }, { request_id: null, duration_ms: 70_000 }]);
  ok("直だけの数", s1.direct.n === 3 && s1.direct.p50 === 12 && s1.direct.p90 === 13.6 && s1.batch.n === 0 && s1.batch.p50 === null, JSON.stringify(s1));
  ok("バッチ・直に戻った・印なしを足しても直の数は1字も変わらない", JSON.stringify(s2.direct) === JSON.stringify(s1.direct), JSON.stringify(s2.direct));
  ok("バッチの数は別（待ちを含む）", s2.batch.n === 2 && s2.batch.p50 === 85 && s2.batch_fallback.n === 1 && s2.batch_fallback.p50 === 1200 && s2.unmarked.n === 1 && s2.unmarked.p50 === 70, JSON.stringify(s2));
  const s3 = llmSecondsByRoute([{ request_id: "req_x", duration_ms: null }, { request_id: "req_y", duration_ms: "abc" }, { request_id: "req_z", duration_ms: -5 }, { request_id: "req_w", duration_ms: "3000" }, { request_id: "req_v" }]);
  ok("悪い入力: 数でない・負の秒は数えない（文字の数は読む）", s3.direct.n === 1 && s3.direct.p50 === 3, JSON.stringify(s3.direct));
  const line = llmSecondsLine(s2);
  ok("報告の1行は道ごと（直／バッチ／直に戻った／印なし の順・混ぜた中央値なし）", line === "Claude の秒（直とバッチを混ぜない）: 直 3回 中央値 12秒・p90 13.6秒／バッチ（待ちを含む） 2回 中央値 85秒・p90 89秒／バッチから直に戻った（待ちを含む） 1回 中央値 1200秒・p90 1200秒／印なし 1回 中央値 70秒・p90 70秒", String(line));
  ok("報告の1行: 数が無ければ出さない", llmSecondsLine(llmSecondsByRoute([])) === null && llmSecondsLine(s1) === "Claude の秒（直とバッチを混ぜない）: 直 3回 中央値 12秒・p90 13.6秒");

  // ── 5. 直に戻った答えの印（中身・状態・ほかの頭はそのまま）──
  const orig = new Response(JSON.stringify({ a: 1 }), { status: 529, statusText: "Overloaded", headers: { "request-id": "req_o", "content-type": "application/json" } });
  const marked = markBatchFallback(orig);
  ok("直に戻った答えに印・状態と request-id はそのまま", marked.headers.get(CLAUDE_BATCH_FALLBACK_HEADER) === "1" && marked.headers.get("request-id") === "req_o" && marked.status === 529 && marked.statusText === "Overloaded" && ((await marked.json()) as { a: number }).a === 1);
  const noBody = new Response(null, { status: 204 });
  ok("中身の無い答えも組み直せる", markBatchFallback(noBody).status === 204 && markBatchFallback(noBody).headers.get(CLAUDE_BATCH_FALLBACK_HEADER) === "1");

  // ── 6. 本当の並び: 記録の係（外）→ バッチの包み（内）→ 作り物の API ──
  let t = 0; // 時計（バッチの待ちで進む・記録の係の秒も同じ時計）
  const msg = (txt: string) => ({ id: "msg_1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: txt }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 300, cache_read_input_tokens: 5000, cache_creation_input_tokens: 2000, cache_creation: { ephemeral_5m_input_tokens: 2000, ephemeral_1h_input_tokens: 0 } } });
  let created: Array<{ custom_id: string; params: Record<string, unknown> }> = [];
  let polls = 0, directCalls = 0;
  const api = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    if (url.endsWith("/v1/messages/batches") && init?.method === "POST") { created = (JSON.parse(String(init.body)) as { requests: typeof created }).requests; return new Response(JSON.stringify({ id: "msgbatch_7", processing_status: "in_progress" }), { status: 200 }); }
    if (url.endsWith("/v1/messages/batches/msgbatch_7")) { polls++; return new Response(JSON.stringify({ processing_status: polls >= 2 ? "ended" : "in_progress", results_url: "https://api.anthropic.com/v1/messages/batches/msgbatch_7/results" }), { status: 200 }); }
    if (url.endsWith("/results")) return new Response(created.map((r) => JSON.stringify({ custom_id: r.custom_id, result: JSON.stringify(r.params).includes("NG") ? { type: "errored", error: {} } : { type: "succeeded", message: msg("答え") } })).join("\n"), { status: 200 });
    if (url.endsWith("/v1/messages")) { directCalls++; t += 4_000; return new Response(JSON.stringify(msg("直の答え")), { status: 200, headers: { "content-type": "application/json", "request-id": `req_direct${directCalls}` } }); }
    return new Response("?", { status: 404 });
  };
  const stats: BatchStats = { batches: 0, requests: 0, ok: 0, fallback: 0, waitedMs: 0 };
  const batchFetch = makeClaudeBatchFetch(api, { env: { EXAM_CLAUDE_BATCH_WINDOW_MS: "1500", EXAM_CLAUDE_BATCH_POLL_MS: "15000" }, stats, log: () => {}, sleep: async (ms) => { t += ms; }, now: () => t });
  const rows: LlmUsageRow[] = []; const pending: Promise<unknown>[] = [];
  const f = wrapFetchWithLlmUsageRecorder(batchFetch, { insert: async (r) => { rows.push(r); }, keepAlive: (p) => { pending.push(p); }, route: () => "script:brain-exam-test", env: "local:final-claude", now: () => t });
  const body = (content: string, stream = false) => JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 400, stream, system: "作り物の system", messages: [{ role: "user", content }] });
  const req = (content: string, stream = false): RequestInit => ({ method: "POST", headers: { "x-api-key": "k", "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: body(content, stream) });
  const [ra, rb, rc] = await Promise.all([f("https://api.anthropic.com/v1/messages", req("一")), f("https://api.anthropic.com/v1/messages", req("二", true)), f("https://api.anthropic.com/v1/messages", req("NG"))]);
  const ta = ((await ra.json()) as { content: Array<{ text: string }> }).content[0].text, tb = await rb.text(), tc = ((await rc.json()) as { content: Array<{ text: string }> }).content[0].text;
  // バッチに出さない呼び出し（fallbacks 付き）＝その場で直
  const rd = await f("https://api.anthropic.com/v1/messages", { ...req("x"), body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 10, fallbacks: "default", messages: [{ role: "user", content: "x" }] }) });
  await rd.text();
  await Promise.all(pending);
  ok("呼んだ側には今まで通りの答え（バッチ・SSE・直に戻った物）", ta === "答え" && tb.includes('"text":"答え"') && tb.includes("message_stop") && tc === "直の答え" && stats.batches === 1 && stats.ok === 2 && stats.fallback === 1, JSON.stringify({ ta, tc, stats }));
  const rid = rows.map((r) => r.request_id).sort();
  ok("記録の印: バッチ2行は batch:<id>・直に戻った1行は batchfb:<request-id>・バッチに出さない1行は request-id のまま", JSON.stringify(rid) === JSON.stringify(["batch:msgbatch_7", "batch:msgbatch_7", "batchfb:req_direct1", "req_direct2"]), JSON.stringify(rid));
  const byRid = (x: string) => rows.filter((r) => r.request_id === x);
  const rowFull = claudeUsageUsd({ ...byRid("req_direct2")[0], request_id: null });
  ok("バッチの行（JSON と SSE の両方）は使用量が読めて、費用は半額", byRid("batch:msgbatch_7").length === 2 && byRid("batch:msgbatch_7").every((r) => r.input_uncached === 1000 && r.output_tokens === 300 && Math.abs(claudeUsageUsd(r) - claudeUsageUsd({ ...r, request_id: null }) / 2) < 1e-12), JSON.stringify(byRid("batch:msgbatch_7").map((r) => [r.stream, r.input_uncached, r.output_tokens])));
  ok("直に戻った行は普通の単価", Math.abs(claudeUsageUsd(byRid("batchfb:req_direct1")[0]) - rowFull) < 1e-12 && rowFull > 0);
  const sec = llmSecondsByRoute(rows);
  ok("秒は道ごと: 直はその場の秒だけ・バッチと直に戻った物は待ちを含む（混ざらない）", sec.direct.n === 1 && sec.direct.p50 === 4 && sec.batch.n === 2 && (sec.batch.p50 ?? 0) >= 30 && sec.batch_fallback.n === 1 && (sec.batch_fallback.p50 ?? 0) >= 30, JSON.stringify(sec));

  console.log(`llm-batch-mark: ${okN} ok / ${ngN} ng`);
  if (ngN) process.exitCode = 1;
})();
