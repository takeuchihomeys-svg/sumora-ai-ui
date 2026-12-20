// 2026-12-20 W2: 拡張の重さと詰まりの物差し（ext-heavy-metrics.ts）
import assert from "node:assert/strict";
import { computeMetrics, searchSeconds, stallKind, pct, nightRebuilds, type AuditRow } from "../ext-heavy-metrics";

let n = 0;
assert.equal(pct([], 0.5), null); n++;
assert.equal(pct([1, 2, 3, 4], 0.5), 2.5); n++;
const rows: AuditRow[] = [
  { created_at: "2026-12-20T02:48:23Z", status: "abandoned", cause_key: "stalled:realpro:dlsend_bar_show", steps: [
    { k: "begin", at: 1_000_000 },
    { k: "dl:one_send_ms", d: "判定10.0s 送り2.1s 手元1", at: 1_010_000 },
    { k: "dl:perf_nav", d: "main.php?method=es 返事待ち1004ms 受取27ms 組立432ms load2608ms 全2608ms", at: 1_020_000 },
    { k: "dl:perf_loaf", d: "main.php?method=es 60秒 止43回 塞632ms 配置1ms 描画・配置=2325", at: 1_030_000 },
    { k: "page:task_api_refresh_res", d: "8000ms timeout", at: 1_040_000 },
  ] },
  { created_at: "2026-12-20T03:00:00Z", status: "finished", cause_key: null, steps: [
    { k: "begin", at: 2_000_000 }, { k: "dl:one_send_ms", d: "判定5.0s 送り40.0s", at: 2_100_000 },
  ] },
  { created_at: "2026-12-20T03:10:00Z", status: "finished", steps: [] },
];
assert.equal(searchSeconds(rows[0]), 40); n++;
assert.equal(searchSeconds(rows[2]), null); n++;
assert.equal(stallKind(rows[0]), "dlsend_bar_show"); n++;
assert.equal(stallKind(rows[1]), null); n++;
const m = computeMetrics(rows);
assert.equal(m.audits, 3); n++;
assert.equal(m.abandoned, 1); n++;
assert.equal(m.stall_rate, 33.3); n++;
assert.deepEqual(m.judge_sec, { n: 2, p50: 7.5, p95: 9.8, ge8: 1 }); n++;
assert.equal(m.send_sec.ge30, 1); n++;
assert.equal(m.realpro_nav_ms.total_p50, 2608); n++;
assert.equal(m.loaf_block_ms.p50, 632); n++;
assert.equal(m.api_refresh_timeouts, 1); n++;
assert.ok(m.timeout_steps >= 1); n++;
assert.deepEqual(m.stall_top, [{ kind: "dlsend_bar_show", n: 1 }]); n++;
assert.equal(m.loop_lost, 0); n++;
assert.equal(m.cut_total, 1); n++;
// 2.8.379: ループが途切れて閉じた回（loop_lost）は途切れ合計に入れる・起き直しの待ちを数える
const m2 = computeMetrics([
  ...rows,
  { created_at: "2026-12-21T03:00:00Z", status: "finished", error_kind: "loop_lost", steps: [
    { k: "sw_lost_inflight", d: "最後の心拍 25秒前・待っていた物 merge_send 40s以上,judge 5s以上・段=wait_batch_done", at: 3_000_000 },
    { k: "sw_wd_wait", d: "起き直し後の見張り 1回目", at: 3_100_000 },
  ] },
  { created_at: "2026-12-21T04:00:00Z", status: "finished", error_kind: "loop_lost", steps: [
    { k: "sw_lost_inflight", d: "最後の心拍 9秒前・待っていた物 merge_send 12s以上・版 2.8.379→2.8.380（再読み込み）", at: 4_000_000 },
  ] },
]);
assert.equal(m2.loop_lost, 2); n++;
assert.equal(m2.cut_total, 3); n++;
assert.equal(m2.cut_rate, 60); n++;
assert.deepEqual(m2.sw_lost, { n: 2, reload: 1, waits: [{ name: "merge_send", n: 2 }, { name: "judge", n: 1 }] }); n++;
assert.equal(m2.sw_wd_wait, 1); n++;
// 夜の作り直し（JST 22:30〜9時）
assert.deepEqual(nightRebuilds([
  { created_at: "2026-12-19T13:23:38Z", scope: "realpro" }, // 22:23 JST＝夜に入らない
  { created_at: "2026-12-19T13:51:02Z", scope: "realpro" }, // 22:51
  { created_at: "2026-12-19T23:52:00Z", scope: "realpro" }, // 08:52
  { created_at: "2026-12-20T01:00:00Z", scope: "itandi" },  // 10:00
]), { realpro: 2 }); n++;
console.log(`ext-heavy-metrics: ${n} 通り OK`);
