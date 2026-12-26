// 記録の口 recordAltUsageChecked（recordAltUsage と同じ1行を書き、書けたかを返す）の試験
// 実行: npx tsx app/lib/__tests__/llm-usage-recorder-checked.test.ts（全 PASS で exit 0・LLM も本物の DB も使わない）
//   偽の PostgREST（127.0.0.1 の小さな http・llm_usage_logs への POST だけ受ける）で、書けた／断られた／返らない／口が無い を確かめる。
// 2026-12-27 作業員W2（台帳 #600・統括役 12/27「① DB（exam_judge）に書けた時は手元に足さない ② 書けなかった時は手元に足す（数え落ちが無い）」）:
//   試験の判定（scripts/brain-exam.ts）は この口の答えで 手元（local-llm-spend）に足すかを決める（scripts/lib/script-usage-record.makeDbElseLocal）。
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

let mode: "ok" | "fail" | "hang" = "ok";
const got: Array<Record<string, unknown>> = [];
const hung: ServerResponse[] = [];
const server = createServer((req: IncomingMessage, res: ServerResponse) => {
  let body = "";
  req.on("data", (c) => { body += String(c); });
  req.on("end", () => {
    if (req.method === "POST" && String(req.url ?? "").startsWith("/rest/v1/llm_usage_logs")) {
      try { const j = JSON.parse(body) as unknown; got.push((Array.isArray(j) ? j[0] : j) as Record<string, unknown>); } catch { /* 読めない体は数えない */ }
      if (mode === "ok") { res.writeHead(201, { "Content-Type": "application/json" }); res.end(); return; }
      if (mode === "fail") { res.writeHead(400, { "Content-Type": "application/json" }); res.end(JSON.stringify({ message: "偽の断り", code: "PGRST000", details: null, hint: null })); return; }
      hung.push(res); return; // 返さない（待ちが切れる形）
    }
    res.writeHead(404); res.end();
  });
});

(async () => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as AddressInfo).port;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-key-for-test";
  process.env.LLM_USAGE_RECORD = "off";
  const rec = await import("../llm-usage-recorder");
  const input = { model: "deepseek-v4-flash", action: "exam_judge", conversationId: null, usage: { input_tokens: 900, cache_read_input_tokens: 128, output_tokens: 40 }, status: 200, errorType: null, durationMs: 0, sysHead: "下書きを採点しない判定の頭", sysKeyFull: null, maxTokens: null, requestId: "ds:id-1" };

  // ② 口が無い（LLM_USAGE_RECORD=off）＝ false（呼ぶ側は手元に足す）・DB には何も送らない
  ok("② 口が無い（LLM_USAGE_RECORD=off）は false・DB に送らない", (await rec.recordAltUsageChecked(input, 1000)) === false && got.length === 0, `got=${got.length}`);
  delete process.env.LLM_USAGE_RECORD;

  // ① DB が受けた（201）＝ true（呼ぶ側は手元に足さない）
  mode = "ok";
  ok("① DB が受けた（201）は true", (await rec.recordAltUsageChecked(input, 3000)) === true);
  const row = got[got.length - 1] ?? {};
  ok("① 書いた行は今までの口と同じ形（名札・モデル・入力・キャッシュ・出力）・1回の印は request_id に", row.action === "exam_judge" && row.model === "deepseek-v4-flash" && row.input_uncached === 900 && row.cache_read === 128 && row.output_tokens === 40 && row.request_id === "ds:id-1", JSON.stringify(row));

  // ② DB が断った（400）＝ false
  mode = "fail";
  ok("② DB が断った（400）は false", (await rec.recordAltUsageChecked({ ...input, requestId: "ds:id-2" }, 3000)) === false);

  // ② 返らない＝待ちが timeoutMs で切れて false（判定を長く止めない）
  mode = "hang";
  const t1 = Date.now();
  const hangOk = (await rec.recordAltUsageChecked({ ...input, requestId: "ds:id-3" }, 300)) === false;
  const waited = Date.now() - t1;
  ok("② 返らない時は待ちが切れて false・待ちは timeoutMs の近く", hangOk && waited >= 250 && waited < 2500, `${waited}ms`);
  for (const h of hung) { try { h.socket?.destroy(); } catch { /* 片付けの失敗は数えない */ } }

  // 今までの口（recordAltUsage・書けたかを返さない）は変わらない: 同じ形で書く・印が無ければ request_id は null
  mode = "ok";
  const before = got.length;
  rec.recordAltUsage({ ...input, requestId: undefined });
  await rec.flushLlmUsage(3000);
  const last = got[got.length - 1] ?? {};
  ok("今までの口（recordAltUsage）は同じ形で書く・印が無ければ request_id は null", got.length === before + 1 && last.action === "exam_judge" && last.request_id === null && last.output_tokens === 40, JSON.stringify(last));

  // 悪い入力: 待ちの秒が 0 や負でも止まらずに答える（1ms で切れる）
  mode = "hang";
  const t2 = Date.now();
  ok("悪い入力: timeoutMs が 0 でも止まらずに false", (await rec.recordAltUsageChecked({ ...input, requestId: "ds:id-4" }, 0)) === false && Date.now() - t2 < 2500, `${Date.now() - t2}ms`);
  for (const h of hung) { try { h.socket?.destroy(); } catch { /* */ } }

  server.closeAllConnections();
  server.close();
  console.log(`llm-usage-recorder-checked: ${pass} 通過 / ${fail} 失敗`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
