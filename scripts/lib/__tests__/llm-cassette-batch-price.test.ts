// 2027-01-01 作業員W2（台帳 #2202）: 録音の「新しく呼んだ $」は、バッチの Claude（llm-claude-batch の答えの頭 x-claude-batch）を記録と同じく半額で数える
// 実行: npx tsx scripts/lib/__tests__/llm-cassette-batch-price.test.ts（自己完結・LLM も DB も使わない。全 PASS で exit 0）
//   実物の形: 12/31 の fin-mindset-gap-near-only-1231（最後の確かめ・予約の回＝バッチ）の brain_full 2回: 道具 $0.1104（普通の単価）対 記録 $0.0552（request_id "batch:…" で半額・#1790）
//   ＝道具÷記録 1.204 の差 $0.0552 がちょうどこの半分。usage の数は 12/31 の記録の行の数（本文は作り物）
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeCassetteFetch, flushCassette, usdOfUsage, cassetteBatchPriceOn, type CassetteStats, type CassetteMode, type CassetteUsage } from "../llm-cassette";
import { claudeUsageUsd } from "../../../app/lib/llm-price";
import { CLAUDE_BATCH_HEADER, CLAUDE_BATCH_FALLBACK_HEADER } from "../../../app/lib/llm-batch-mark";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) { pass++; console.log(`✓ ${name}`); } else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

const dir = mkdtempSync(join(tmpdir(), "cassette-batch-price-"));
const newStats = (mode: CassetteMode): CassetteStats => ({ mode, dir, total: { real: 0, realUsd: 0, replayed: 0, replayUsd: 0, missed: 0, unrecordable: 0 }, byAction: new Map(), byTag: new Map(), misses: [] });
// 12/31 の記録の行の数（brain_full の1回目）
const U = { input_tokens: 12_421, cache_read_input_tokens: 64_210, cache_creation_input_tokens: 0, output_tokens: 1_483 };
const FULL = claudeUsageUsd({ model: "claude-sonnet-5-5", input_uncached: U.input_tokens, cache_read: U.cache_read_input_tokens, cache_write: 0, output_tokens: U.output_tokens });
let innerCalls = 0;
const innerWith = (headers: Record<string, string>) => async () => {
  innerCalls++;
  return new Response(JSON.stringify({ id: `msg_${innerCalls}`, type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: U }),
    { status: 200, headers: { "content-type": "application/json", ...headers } });
};
const URL_A = "https://api.anthropic.com/v1/messages";
const req = (content: string) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 100, messages: [{ role: "user", content }] }) });
const quiet = () => {};
const once = async (headers: Record<string, string>, env: Record<string, string | undefined>, content: string): Promise<CassetteStats> => {
  const s = newStats("record");
  const f = makeCassetteFetch(innerWith(headers), { mode: "record", dir, stats: s, env, log: quiet, transportFp: "" });
  const r = await f(URL_A, req(content));
  await r.text();
  await flushCassette();
  return s;
};

(async () => {
  ok("下ごしらえ: 普通の単価の額（Sonnet 5.5・入力 $2・読み $0.2・出力 $10）", Math.abs(FULL - 0.052514) < 1e-9, String(FULL));
  // 純関数: request_id で半額（記録の claudeUsageUsd と同じ決まり）
  const cu: CassetteUsage = { model: "claude-sonnet-5-5", input_uncached: U.input_tokens, cache_read: U.cache_read_input_tokens, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: U.output_tokens };
  const at = new Date().toISOString();
  ok("usdOfUsage: request_id 無しは普通の単価（今まで通り）", Math.abs((await usdOfUsage(cu, at)) - FULL) < 1e-12);
  ok("usdOfUsage: batch: は半額", Math.abs((await usdOfUsage(cu, at, "batch:msgbatch_x")) - FULL / 2) < 1e-12);
  ok("usdOfUsage: batchfb:（バッチに出して直に戻った）は普通の単価", Math.abs((await usdOfUsage(cu, at, "batchfb:req_x")) - FULL) < 1e-12);
  const ds: CassetteUsage = { model: "deepseek-v4-pro", input_uncached: 10_000, cache_read: 2_000, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 1_000 };
  ok("usdOfUsage: Claude でない物は request_id を見ない（batch: でも同じ額）", Math.abs((await usdOfUsage(ds, at, "batch:x")) - (await usdOfUsage(ds, at))) < 1e-12);
  // 録音の包み（本物の形）: バッチの答えの頭を記録の係と同じに読む
  const sB = await once({ [CLAUDE_BATCH_HEADER]: "msgbatch_01" }, {}, "問い 1");
  ok("★ バッチの答え（x-claude-batch）の新しく呼んだ $ は半額＝記録と同じ", sB.total.real === 1 && Math.abs(sB.total.realUsd - FULL / 2) < 1e-9, `${sB.total.realUsd} ${FULL / 2}`);
  const sD = await once({ "request-id": "req_01" }, {}, "問い 2");
  ok("直の答え（request-id だけ）は普通の単価", sD.total.real === 1 && Math.abs(sD.total.realUsd - FULL) < 1e-9, String(sD.total.realUsd));
  const sF = await once({ [CLAUDE_BATCH_FALLBACK_HEADER]: "1", "request-id": "req_02" }, {}, "問い 3");
  ok("バッチから直に戻った答え（x-claude-batch-fallback）は普通の単価", sF.total.real === 1 && Math.abs(sF.total.realUsd - FULL) < 1e-9, String(sF.total.realUsd));
  const sOff = await once({ [CLAUDE_BATCH_HEADER]: "msgbatch_02" }, { EXAM_CASSETTE_BATCH_PRICE: "off" }, "問い 4");
  ok("止めた形（EXAM_CASSETTE_BATCH_PRICE=off）: バッチでも普通の単価（前の数え）", sOff.total.real === 1 && Math.abs(sOff.total.realUsd - FULL) < 1e-9, String(sOff.total.realUsd));
  ok("スイッチ: 既定は on・off だけ止める（大文字・空白も）", cassetteBatchPriceOn({}) && cassetteBatchPriceOn({ EXAM_CASSETTE_BATCH_PRICE: "on" }) && !cassetteBatchPriceOn({ EXAM_CASSETTE_BATCH_PRICE: " OFF " }));
  // 12/31 の fin-mindset の形: Claude 2回（バッチ）の道具は記録の半額の和と同じ
  const tool2 = FULL / 2 + claudeUsageUsd({ model: "claude-sonnet-5-5", input_uncached: 16_048, cache_read: 64_210, cache_write: 0, output_tokens: 1_295 }) / 2;
  ok("12/31 fin-mindset: Claude 2回の道具は $0.0552（記録の半額と同じ＝道具÷記録の差 $0.0552 が消える）", Math.abs(tool2 - 0.0552) < 0.00005, String(tool2));
  // 台本の字: 記録の係と同じ読み（usageRequestIdOf）を録る所で使う・額を出す所は1つ
  const src = readFileSync(join(__dirname, "..", "llm-cassette.ts"), "utf8");
  ok("台本: 録る所は usageRequestIdOf(res.headers) を札の内でだけ渡す・額を出す所は定義と呼ぶ所の2つ",
    src.includes("usdOfUsage(usage, priceAt, cassetteBatchPriceOn(env) ? usageRequestIdOf(res.headers) : null)") && (src.match(/usdOfUsage\(/g) ?? []).length === 2);
  rmSync(dir, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
