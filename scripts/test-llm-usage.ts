// scripts/test-llm-usage.ts — テストの LLM の使い方を llm_usage_logs で確かめる（読み取りのみ・LLM は呼ばない）
//
// 2026-10-01 竹内「テスト行う際必ずこのやりかた（ブレインのぶぶん）読むようにしたらいける。1～4すべて改善する」（手順書 memory/test_protocol_brain.md）
//   テストの報告に必ず付ける数（model・回数・費用・漏れ・止めた呼び出し・試験の会話以外）を1回で出す。
//   ① env=local*（手元）の行を env × route × action × model で数え、費用（llm-price の単価・DeepSeek は時間帯で倍）を出す
//   ② 漏れ: env=local:deepseek-all で Claude（status<400）に行った行（0 でなければ漏れ）
//     2026-12-26 作業員W1（#1800）: 許しで通した行（env=…:deepseek-all:allow）は漏れと分けて「許した」に出す（app/lib/llm-test-mode の splitTestClaudeUsage・status 0＝出口を越えた通信の失敗も数える。
//     11/01〜12/26 の deepseek-all の status 0 の Claude の行は0本＝旧の 0<status<400 と数は同じ）
//   ③ 止めた: error_type=test_blocked の行（テストの歯止めが止めた呼び出し・費用0）
//   ④ 試験の会話（YUMA・YUMA2〜＝isTestOnlyConversation）以外の会話の行（テストでは 0 のはず）
//     2026-12-25 作業員W2（統括役の頼み）: 前は YUMA だけを試験の会話と見て、試験のレーン（YUMA2〜）の行を全部 ⛔ と数えた（12/24 の晩 485回）＝scripts/lib/test-usage-foreign.ts
// 2026-12-26 作業員W1（#1790）: Claude のバッチ（request_id が batch:<id>）は半額で数え（llm-price）、うちバッチの回数と額・Claude の秒を道ごと（直とバッチを混ぜない）に出す
// 実行: npx tsx --env-file=.env.local scripts/test-llm-usage.ts [--since=2026-10-01T08:00:00Z|--hours=3] [--route=script:yuma-xxx] [--rows]
import { createClient } from "@supabase/supabase-js";
import { claudeUsageUsd, altUsageUsd } from "../app/lib/llm-price";
import { isBatchRequestId, llmSecondsByRoute, llmSecondsLine } from "../app/lib/llm-batch-mark";
import { splitTestClaudeUsage } from "../app/lib/llm-test-mode";
import { convHead, foreignTestRows } from "./lib/test-usage-foreign";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "");
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const since = arg("since") ?? new Date(Date.now() - Number(arg("hours") ?? "3") * 3600_000).toISOString();
const route = arg("route");

type Row = { created_at: string; route: string | null; model: string | null; status: number; error_type: string | null; action: string | null; conversation_id: string | null; env: string | null;
  input_uncached: number; cache_read: number; cache_write_5m: number; cache_write_1h: number; cache_write: number; output_tokens: number; request_id: string | null; duration_ms: number | null };

async function main() {
  const rows: Row[] = [];
  for (let p = 0; p < 50; p++) {
    let q = sb.from("llm_usage_logs").select("created_at, route, model, status, error_type, action, conversation_id, env, input_uncached, cache_read, cache_write_5m, cache_write_1h, cache_write, output_tokens, request_id, duration_ms")
      .gte("created_at", since).like("env", "local%").order("created_at").range(p * 1000, p * 1000 + 999);
    if (route) q = q.eq("route", route);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  const isClaude = (r: Row) => /claude/.test(r.model ?? "");
  const usd = (r: Row) => (isClaude(r) ? claudeUsageUsd(r) : altUsageUsd(r));
  console.log(`=== テストの LLM（env=local*・${since} 以降${route ? `・route=${route}` : ""}）: ${rows.length}行 ===`);
  const by = new Map<string, { n: number; usd: number }>();
  for (const r of rows) {
    const k = `${r.env} | ${r.route ?? "-"} | ${r.action ?? "(名札なし)"} | ${r.model}${r.error_type ? ` | ${r.error_type}` : ""}`;
    const v = by.get(k) ?? { n: 0, usd: 0 }; v.n++; v.usd += usd(r); by.set(k, v);
  }
  for (const [k, v] of [...by].sort((a, b) => b[1].usd - a[1].usd)) console.log(`  ${String(v.n).padStart(4)}回 $${v.usd.toFixed(4)}  ${k}`);
  const claude = rows.filter((r) => isClaude(r) && r.status > 0 && r.status < 400);
  const alt = rows.filter((r) => !isClaude(r) && r.error_type !== "test_blocked");
  console.log(`\n費用: Claude ${claude.length}回 $${claude.reduce((s, r) => s + usd(r), 0).toFixed(4)}／DeepSeek・Jev 等 ${alt.length}回 $${alt.reduce((s, r) => s + usd(r), 0).toFixed(4)}`);
  const batch = claude.filter((r) => isBatchRequestId(r.request_id));
  if (batch.length) console.log(`  うちバッチ（半額で数えた） ${batch.length}回 $${batch.reduce((s, r) => s + usd(r), 0).toFixed(4)}`);
  { const sec = llmSecondsLine(llmSecondsByRoute(claude)); if (sec) console.log(`  ${sec}`); }
  // 2026-12-26 作業員W1（#1800）: 漏れと許した（LLM_TEST_ALLOW_CLAUDE・env の :allow）を1つの関数で分ける（包みの終わり・開発サーバの見張り・朝の点検 audit-night-cost と同じ）
  const sp = splitTestClaudeUsage(rows);
  const leaks = sp.leak;
  console.log(`② 漏れ（deepseek-all で許しの印の無い Claude）: ${leaks.length}回 ${leaks.length ? "⛔" : "✓"}${leaks.length ? "（12/26 より前の行は印が無い＝許した物もここに出る）" : ""}`);
  for (const r of leaks.slice(0, 20)) console.log(`    ${r.created_at.slice(0, 19)} ${r.route ?? "-"} ${r.action ?? "(名札なし)"} ${r.model}`);
  console.log(`   許した（LLM_TEST_ALLOW_CLAUDE の名札・env=…:deepseek-all:allow）: ${sp.allowed.length}回 $${sp.allowed.reduce((s, r) => s + usd(r), 0).toFixed(4)}${sp.allowed.length ? "（費用は報告に書く）" : ""}`);
  for (const r of sp.allowed.slice(0, 10)) console.log(`    ${r.created_at.slice(0, 19)} ${r.route ?? "-"} ${r.action ?? "(名札なし)"} ${r.model}`);
  const blocked = rows.filter((r) => r.error_type === "test_blocked");
  console.log(`③ テストの歯止めで止めた: ${blocked.length}回`);
  for (const r of blocked.slice(0, 20)) console.log(`    ${r.created_at.slice(0, 19)} ${r.route ?? "-"} ${r.action ?? "(名札なし)"}`);
  const foreign = foreignTestRows(rows);
  console.log(`④ 試験の会話（YUMA・YUMA2〜）以外の会話（テストの env）: ${foreign.length}回 ${foreign.length ? "⛔" : "✓"}`);
  for (const r of foreign.slice(0, 20)) console.log(`    ${r.created_at.slice(0, 19)} ${r.env} ${r.action} ${convHead(r.conversation_id)}`);
  if (process.argv.includes("--rows")) for (const r of rows) console.log(`  ${r.created_at.slice(11, 19)} ${r.env} ${r.route ?? "-"} ${r.action ?? "-"} ${r.model} st=${r.status} ${r.error_type ?? ""} conv=${String(r.conversation_id ?? "-").slice(0, 8)} $${usd(r).toFixed(4)}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
