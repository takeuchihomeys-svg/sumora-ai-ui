/**
 * 拡張の重さと詰まりの物差し（読むだけ・DB に書かない）— 直しの前と後を同じ物差しで比べる
 *
 * 2026-12-20 作業員W2（竹内さん「今もかなり重くて、それ詰まることとかも結構ある・原因はもう全部カーソルで合ってるのか」）
 *   重さ: 1回の検索の秒・1件の判定（/api/property-brain/judge）と送りの秒・リアプロの頁の読み込み・頁の止まり（perf_loaf の塞ぎ）
 *   詰まり: abandoned の率・cause_key stalled:* の上位・時間切れの手・API の読み直しの時間切れ
 *   サーバー: 夜の学びの束の作り直しの回数・統括 Pro の呼び出し回数とキャッシュの当たり
 *
 * 実行: npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --days=7
 *       npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --from=2026-12-13 --to=2026-12-20   （直し前）
 *       npx tsx --env-file=.env.local scripts/ext-heavy-baseline.ts --from=2026-12-21 --to=2026-12-28   （直し後）  --json で JSON
 * ⚠ 営業時間（9〜22時）は --days=7 程度まで（search_audits の steps を読む・約1,500行）
 */
import { supabase } from "../app/lib/supabase-server";
import { computeMetrics, nightRebuilds, type AuditRow } from "./lib/ext-heavy-metrics";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const days = Number(arg("days") ?? 7);
const to = arg("to") ? new Date(arg("to") + "T00:00:00+09:00") : new Date();
const from = arg("from") ? new Date(arg("from") + "T00:00:00+09:00") : new Date(to.getTime() - days * 86_400_000);
const asJson = process.argv.includes("--json");

async function readAll<T>(table: string, cols: string, eq?: [string, string]): Promise<T[]> {
  const out: T[] = [];
  for (let off = 0; off < 20_000; off += 500) {
    let q = supabase.from(table).select(cols);
    if (eq) q = q.eq(eq[0], eq[1]);
    const { data, error } = await q.gte("created_at", from.toISOString()).lt("created_at", to.toISOString()).order("created_at", { ascending: true }).range(off, off + 499);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...((data ?? []) as unknown as T[]));
    if (!data || data.length < 500) break;
  }
  return out;
}

async function main() {
  const audits = await readAll<AuditRow>("search_audits", "created_at, status, cause_key, error_kind, mode, site, steps");
  const m = computeMetrics(audits);
  const bundles = await readAll<{ created_at: string; scope: string | null }>("human_learn_profile", "created_at, scope");
  const pro = await readAll<{ input_uncached: number | null; cache_read: number | null; duration_ms: number | null }>(
    "llm_usage_logs", "input_uncached, cache_read, duration_ms", ["action", "learn_supervisor_pro"],
  );
  const inTok = pro.reduce((s, r) => s + (Number(r.input_uncached) || 0), 0);
  const hitTok = pro.reduce((s, r) => s + (Number(r.cache_read) || 0), 0);
  const out = {
    window: { from: from.toISOString(), to: to.toISOString() },
    ext: m,
    server: {
      learn_bundles: bundles.length,
      learn_bundles_night: nightRebuilds(bundles),
      supervisor_pro_calls: pro.length,
      supervisor_pro_cache_hit_pct: inTok + hitTok ? Math.round((hitTok / (inTok + hitTok)) * 1000) / 10 : null,
    },
  };
  if (asJson) { console.log(JSON.stringify(out, null, 2)); return; }
  const f = (v: unknown) => (v == null ? "—" : String(v));
  console.log(`期間 ${out.window.from.slice(0, 16)} 〜 ${out.window.to.slice(0, 16)}（UTC）`);
  console.log(`■ 詰まり: 検索 ${m.audits}回・完了 ${m.finished}・止まり(abandoned) ${m.abandoned}（${f(m.stall_rate)}%）・時間切れの手 ${m.timeout_steps}・API 読み直しの時間切れ ${m.api_refresh_timeouts}`);
  console.log(`  途切れ合計（abandoned＋ループ途切れ loop_lost ${m.loop_lost}）${m.cut_total}（${f(m.cut_rate)}%）← 2.8.378 までと比べる時はこちら`);
  console.log(`  裏が落ちた時に待っていた物（sw_lost_inflight ${m.sw_lost.n}回・再読み込み ${m.sw_lost.reload}）: ${m.sw_lost.waits.map((w) => `${w.name}×${w.n}`).join("・") || "なし"}・起き直し後の見張りの待ち ${m.sw_wd_wait}行`);
  console.log(`  止まった所の上位: ${m.stall_top.map((s) => `${s.kind}×${s.n}`).join("・") || "なし"}`);
  console.log(`■ 重さ: 1回の検索 p50 ${f(m.search_sec.p50)}秒・p95 ${f(m.search_sec.p95)}秒（${m.search_sec.n}回）`);
  console.log(`  1件の判定 p50 ${f(m.judge_sec.p50)}秒・p95 ${f(m.judge_sec.p95)}秒・8秒以上 ${m.judge_sec.ge8}/${m.judge_sec.n}`);
  console.log(`  1件の送り p50 ${f(m.send_sec.p50)}秒・p95 ${f(m.send_sec.p95)}秒・30秒以上 ${m.send_sec.ge30}/${m.send_sec.n}`);
  console.log(`  リアプロの頁 返事待ち p50 ${f(m.realpro_nav_ms.wait_p50)}ms・全体 p50 ${f(m.realpro_nav_ms.total_p50)}ms・p95 ${f(m.realpro_nav_ms.total_p95)}ms（${m.realpro_nav_ms.n}回）`);
  console.log(`  頁の止まり（60秒あたりの塞ぎ）p50 ${f(m.loaf_block_ms.p50)}ms・p95 ${f(m.loaf_block_ms.p95)}ms（${m.loaf_block_ms.n}回）`);
  console.log(`■ サーバー: 学びの束 ${bundles.length}行（夜 ${JSON.stringify(out.server.learn_bundles_night)}）・統括 Pro ${pro.length}回・キャッシュの当たり ${f(out.server.supervisor_pro_cache_hit_pct)}%`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
