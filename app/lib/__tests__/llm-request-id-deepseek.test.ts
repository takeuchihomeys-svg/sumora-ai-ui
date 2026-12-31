// app/lib/__tests__/llm-request-id-deepseek.test.ts — request_id のある DeepSeek の行（試験の判定の "ds:<答えの id>"）が費用・バッチの印・Claude の秒を変えない
// 実行: npx tsx app/lib/__tests__/llm-request-id-deepseek.test.ts（自己完結・LLM も DB も使わない・作り物の値と倉庫のコードを読むだけ。全 ok で exit 0）
//
// 2026-12-27 作業員W2（台帳 #600・統括役 12/27 5時台の条件②「request_id のある DeepSeek の行が、llm-price の額は今と同じ・isBatchRequestId は false・
//   Claude の秒とバッチの数に入らない」）。12/27 から試験の判定（scripts/brain-exam.ts）が DeepSeek の行の request_id に "ds:<答えの id>" を入れる
//   （手元の記録の reqId と1対1で突き合わせるため・scripts/lib/script-usage-record.judgeCallId）。それまで request_id が入るのは Claude の行だけだった。
//   読む所は先に model で絞る（Claude の行だけに batch: の半額と秒の道を当てる）。読む所が増えたら、絞っているかを確かめて名簿に足す。
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { altUsageUsd, claudeUsageUsd } from "../llm-price";
import { isBatchRequestId, llmCallRouteOf, llmSecondsByRoute, BATCH_REQUEST_ID_PREFIX, BATCH_FALLBACK_REQUEST_ID_PREFIX } from "../llm-batch-mark";
import { addRow } from "../llm-budget-route-server";
import { judgeCallId, DEEPSEEK_REQUEST_ID_PREFIX } from "../../../scripts/lib/script-usage-record";

let fail = 0, pass = 0;
function ok(name: string, cond: boolean, detail = "") { if (cond) pass++; else { fail++; console.error(`✗ ${name}${detail ? `\n   ${detail}` : ""}`); } }

// 書く所が作る値（本物の関数）
const dsId = judgeCallId("930c60df-bf64-41c9-a88e-3ec75f81e00e", () => "x");
ok("書く所の値は ds: で始まる（Claude の batch:・batchfb: と取り違えない）", dsId.startsWith(DEEPSEEK_REQUEST_ID_PREFIX) && !dsId.startsWith(BATCH_REQUEST_ID_PREFIX) && !dsId.startsWith(BATCH_FALLBACK_REQUEST_ID_PREFIX), dsId);

// ─── llm-price の額は今と同じ（request_id があっても無くても） ───
const ds = (o: Record<string, unknown> = {}) => ({ id: 1, model: "deepseek-v4-flash", input_uncached: 900, cache_read: 128, cache_write: 0, cache_write_5m: 0, cache_write_1h: 0, output_tokens: 40, created_at: "2026-12-26T14:00:00Z", ...o });
const peakAt = "2026-12-28T02:00:00Z", offAt = "2026-12-28T15:00:00Z"; // 月曜 JST 11時（混雑の倍）・火曜 JST 0時（倍なし）
for (const at of [peakAt, offAt]) {
  const base = altUsageUsd(ds({ created_at: at }) as never);
  ok(`altUsageUsd: 印のある DeepSeek の行も額は同じ（${at}）`, base > 0 && altUsageUsd(ds({ created_at: at, request_id: dsId }) as never) === base && altUsageUsd(ds({ created_at: at, request_id: null }) as never) === base && altUsageUsd(ds({ created_at: at, request_id: `${BATCH_REQUEST_ID_PREFIX}x` }) as never) === base, String(base));
}
ok("自己点検: 混雑の倍の道も通っている（印のある行で倍が外れたり重なったりしない）", altUsageUsd(ds({ created_at: peakAt, request_id: dsId }) as never) === 2 * altUsageUsd(ds({ created_at: offAt, request_id: dsId }) as never));
ok("claudeUsageUsd: DeepSeek の行は印があっても 0 のまま（Claude の単価を当てない）", claudeUsageUsd(ds({ request_id: dsId }) as never) === 0 && claudeUsageUsd(ds({ request_id: `${BATCH_REQUEST_ID_PREFIX}x` }) as never) === 0);
{
  const a = { claudeUsd: 0, openaiUsd: 0, deepseekUsd: 0 }, b = { claudeUsd: 0, openaiUsd: 0, deepseekUsd: 0 };
  addRow(a, ds() as never); addRow(b, ds({ request_id: dsId }) as never);
  ok("月の使用額と晩の実の額（llm-budget-route-server.addRow）: 印のある DeepSeek の行も DeepSeek の額に同じだけ・Claude に入らない", a.deepseekUsd > 0 && a.deepseekUsd === b.deepseekUsd && b.claudeUsd === 0 && b.openaiUsd === 0, JSON.stringify({ a, b }));
}

// ─── isBatchRequestId は false ───
ok("isBatchRequestId: ds:<id> は false", isBatchRequestId(dsId) === false);
ok("悪い入力: 答えの id が batch: で始まっても ds: が先なので false", isBatchRequestId(judgeCallId("batch:abc", () => "x")) === false && isBatchRequestId(judgeCallId("batchfb:abc", () => "x")) === false);
ok("自己点検: 本物のバッチの印は true のまま（比べの物差しが壊れていない）", isBatchRequestId(`${BATCH_REQUEST_ID_PREFIX}msgbatch_1`) === true);

// ─── Claude の秒とバッチの数に入らない（読む所は先に model で絞る） ───
{
  const claude = (o: Record<string, unknown>) => ({ model: "claude-sonnet-5-5", status: 200, duration_ms: 12_000, request_id: "req_1", ...o });
  const rows = [claude({}), claude({ request_id: `${BATCH_REQUEST_ID_PREFIX}b1`, duration_ms: 80_000 }), { model: "deepseek-v4-flash", status: 200, duration_ms: 0, request_id: dsId }];
  const isClaude = (r: { model?: unknown }) => /claude/.test(String(r.model ?? ""));
  const sec = llmSecondsByRoute(rows.filter(isClaude));
  const batchN = rows.filter(isClaude).filter((r) => isBatchRequestId(r.request_id as string)).length;
  ok("model で絞った Claude の秒: 直 1（12秒）・バッチ 1・DeepSeek の行は入らない", sec.direct.n === 1 && sec.direct.p50 === 12 && sec.batch.n === 1 && batchN === 1, JSON.stringify(sec));
  // 自己点検: 絞らずに渡すと DeepSeek の行（秒 0）が「直」に混ざる＝絞りが要る理由（llmCallRouteOf は ds: を直と読む）
  const unfiltered = llmSecondsByRoute(rows);
  ok("自己点検: 絞らないと ds: の行は直に混ざる（だから読む所は先に model で絞る）", llmCallRouteOf(dsId) === "direct" && unfiltered.direct.n === 2, JSON.stringify(unfiltered.direct));
}

// ─── 読む所の名簿（印の関数を使う所は先に Claude の行に絞っている） ───
{
  const ROOT = join(__dirname, "..", "..", "..");
  const src = (p: string) => readFileSync(join(ROOT, p), "utf8").replace(/\r\n/g, "\n");
  const harness = src("scripts/lib/llm-test-harness.ts");
  ok("llm-test-harness: バッチの数と秒は Claude の行の枝の中だけ（isClaude で絞ってから isBatchRequestId・claudeOk）", /if \(isClaude && r\.status < 400\) \{[^\n]*claudeOk\.push\(r\)[^\n]*isBatchRequestId\(r\.request_id\)/.test(harness) && /claudeSec: llmSecondsByRoute\(claudeOk\)/.test(harness) && (harness.match(/isBatchRequestId\(/g) ?? []).length === 1);
  const usage = src("scripts/test-llm-usage.ts");
  ok("test-llm-usage: バッチの数と秒は Claude に絞った行（claude）から", /const claude = rows\.filter\(\(r\) => isClaude\(r\)/.test(usage) && /const batch = claude\.filter\(\(r\) => isBatchRequestId\(r\.request_id\)\)/.test(usage) && /llmSecondsByRoute\(claude\)/.test(usage) && (usage.match(/isBatchRequestId\(/g) ?? []).length === 1);
  const conductor = src("scripts/exam-conductor.ts");
  ok("exam-conductor の晩の実の額（select に request_id）は addRow（model で振り分け）を通る＝上の addRow の点検がここにも効く", /await import\("\.\.\/app\/lib\/llm-budget-route-server"\)/.test(conductor) && /for \(const r of rows\) \{ addRow\(acc, r\);/.test(conductor));
  const price = src("app/lib/llm-price.ts");
  const altBody = price.slice(price.indexOf("export function altUsageUsd"), price.indexOf("export function altUsageUsd") + 600);
  ok("llm-price: バッチの半額は claudeUsageUsd の中だけ・altUsageUsd は request_id を読まない", (price.match(/isBatchRequestId\(/g) ?? []).length === 1 && !/request_id/.test(altBody.split("\n}\n")[0]));
  // 印の関数（isBatchRequestId・llmSecondsByRoute・llmCallRouteOf）を使う所が増えたら止める（絞っているかを確かめて名簿に足す）
  let files: string[] = [];
  try {
    files = execFileSync("git", ["grep", "-l", "-E", "isBatchRequestId|llmSecondsByRoute|llmCallRouteOf", "--", "app", "scripts"], { cwd: ROOT, encoding: "utf8" }).split(/\r?\n/).filter((f) => f && !/__tests__/.test(f));
  } catch { files = []; }
  const KNOWN = ["app/lib/llm-batch-mark.ts", "app/lib/llm-price.ts", "scripts/lib/llm-claude-batch.ts", "scripts/lib/llm-test-harness.ts", "scripts/test-llm-usage.ts"];
  const extra = files.filter((f) => !KNOWN.includes(f));
  ok("印の関数を使う所は名簿の5つだけ（増えたら先に model で絞っているかを確かめて名簿に足す）", files.length > 0 && extra.length === 0, `増えた: ${extra.join("・")}／全部: ${files.join("・")}`);
  for (const f of ["app/lib/llm-usage-recorder.ts", "app/lib/llm-batch-mark.ts"]) ok(`注: ${f} に「request_id はもう Claude だけではない・先に model で絞る」`, /request_id はもう Claude だけではない[^\n]*先に model で絞る/.test(src(f)));
}

console.log(`llm-request-id-deepseek: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
