// npx tsx app/lib/__tests__/audit-loop-lost.test.ts
// 2026-12-20 W2: 裏が落ちた回（loop_lost）を別に数える・見回りを最後の進みから数える・merge-pdfs の時間の内訳・?id= の会話の絞り
import assert from "node:assert/strict";
import { isLoopLost, loopLostStage, loopLostVerdict, lastProgressMs, sweepShouldAbandon, loopLostSeparateOn, sweepFromLastStepOn } from "../audit-loop-lost";
import { runSearchAuditChecks, needsDiagnosis, causeTitle, type AuditInput } from "../search-audit-check";
import { summarizeAudits } from "../learn-audit-summary";
import { buildDailyDigest, isFailedRun } from "../search-audit-daily";
import { trulyAbnormal } from "../screen-watch";
import { createMergePdfsTimer } from "../merge-pdfs-timing";
import { parentConvIdsToFetch } from "../customer-list-page";

let n = 0;
const ok = (name: string, fn: () => void) => { fn(); n++; console.log("OK", name); };
const setSep = (on: boolean) => { if (on) process.env.LOOP_LOST_SEPARATE = "on"; else delete process.env.LOOP_LOST_SEPARATE; };

const MIN = 60_000;
const T0 = Date.parse("2026-12-20T09:00:00Z");
// 本番の形（拡張 2.8.379 background.js:6267・sw_lost_inflight）
const LOST_STEPS = [
  { k: "fill_start", d: "", at: T0 + 1 * MIN },
  { k: "dl:sort_ad_found", d: "", at: T0 + 8 * MIN },
  { k: "sw_lost_inflight", d: "最後の心拍 36秒前・3秒を超える待ちは無し・段=wait_fill_done", at: T0 + 80 * MIN },
  { k: "bulk_loop_lost", d: "一括ループが途切れていた→sw_restart_before_search・最後の動き dl:sort_ad_found から0.0分", at: T0 + 80 * MIN },
];
const lostRow = (over: Partial<AuditInput> = {}): AuditInput => ({
  status: "finished", site: "realpro", error_kind: "loop_lost", error: "loop_lost: sw_restart_before_search",
  steps: LOST_STEPS as never, created_at: new Date(T0).toISOString(), ...over,
} as AuditInput);

// ── 1. 段の読み ──
ok("最後の段は bulk_loop_lost の「最後の動き … から」を先に読む", () => assert.equal(loopLostStage(LOST_STEPS), "dl:sort_ad_found"));
ok("bulk_loop_lost が none なら sw_lost_inflight の段=", () => assert.equal(loopLostStage([
  { k: "sw_lost_inflight", d: "最後の心拍 36秒前・段=wait_fill_done" },
  { k: "bulk_loop_lost", d: "一括ループが途切れていた→x・最後の動き none から?" },
]), "wait_fill_done"));
ok("印しか無い時は印でない最後の段", () => assert.equal(loopLostStage([{ k: "fill_start" }, { k: "dl:api_wait" }, { k: "sw_wd_wait" }]), "fill_start"));
ok("steps が無い・壊れている時は none", () => { assert.equal(loopLostStage(null), "none"); assert.equal(loopLostStage("x"), "none"); });
ok("isLoopLost は error_kind か error の頭", () => {
  assert.equal(isLoopLost({ error_kind: "loop_lost" }), true);
  assert.equal(isLoopLost({ error: "loop_lost: sw" }), true);
  assert.equal(isLoopLost({ error_kind: "watchdog", error: "watchdog" }), false);
  assert.equal(isLoopLost(null), false);
});
ok("loopLostVerdict は warn・0件でない・鍵は loop_lost:<site>:<段>", () => {
  const v = loopLostVerdict("realpro", LOST_STEPS);
  assert.equal(v.cause_key, "loop_lost:realpro:dl:sort_ad_found");
  assert.equal(v.severity, "warn");
  assert.equal(needsDiagnosis(v), false);
});

// ── 1. 点検（スイッチ off は今まで通り・on は別の札） ──
ok("off: 今まで通り error:realpro:loop_lost の bad・見立てを頼む", () => {
  setSep(false);
  assert.equal(loopLostSeparateOn(), false);
  const v = runSearchAuditChecks(lostRow());
  assert.equal(v.severity, "bad");
  assert.ok(v.cause_keys.includes("error:realpro:loop_lost"));
  assert.equal(needsDiagnosis(v), true);
});
ok("on: 札は LOOP_LOST だけ・warn・見立てを頼まない", () => {
  setSep(true);
  const v = runSearchAuditChecks(lostRow({ intended: { station_names: ["梅田"] } as never, filled: { form: {} } as never }));
  assert.deepEqual(v.checks.map((c) => c.code), ["LOOP_LOST"]);
  assert.equal(v.cause_key, "loop_lost:realpro:dl:sort_ad_found");
  assert.equal(v.severity, "warn");
  assert.equal(needsDiagnosis(v), false);
  setSep(false);
});
ok("on: steps 無しで届いた finished も DB の steps と重ねれば段が出る（recordFinished の重ね方）", () => {
  setSep(true);
  const dbRow = { steps: LOST_STEPS, site: "realpro", created_at: new Date(T0).toISOString() };
  const body = { status: "finished", error_kind: "loop_lost", error: "loop_lost: restore_failed" }; // steps も ext_version も無い
  const merged = { ...dbRow, ...body } as unknown as AuditInput;
  assert.equal(runSearchAuditChecks(merged).cause_key, "loop_lost:realpro:dl:sort_ad_found");
  setSep(false);
});
ok("on: error_kind 無しでも error の頭 loop_lost: で別に数える", () => {
  setSep(true);
  assert.equal(runSearchAuditChecks(lostRow({ error_kind: null })).checks[0].code, "LOOP_LOST");
  setSep(false);
});
ok("on: 他の失敗（watchdog）は今まで通り bad", () => {
  setSep(true);
  const v = runSearchAuditChecks({ status: "finished", site: "realpro", error_kind: "watchdog", error: "watchdog" } as AuditInput);
  assert.equal(v.severity, "bad");
  assert.ok(v.cause_keys.includes("error:realpro:watchdog"));
  setSep(false);
});
ok("causeTitle に loop_lost", () => assert.match(causeTitle("loop_lost:realpro:dl:sort_ad_found"), /裏が落ちて/));

// ── 1. 統括の集計（完走率の分母から外す） ──
const NOW = T0 + 120 * MIN;
const sRows = [
  { created_at: new Date(T0).toISOString(), status: "finished", error_kind: "loop_lost", error: "loop_lost: x", steps: LOST_STEPS, ext_version: "2.8.379" },
  { created_at: new Date(T0).toISOString(), status: "finished", ext_version: "2.8.379", filled: { ops: [1] } },
  { created_at: new Date(T0).toISOString(), status: "abandoned", error: "無進捗", ext_version: "2.8.379", filled: { ops: [1] } },
];
ok("集計 off: loop_lost は完走に数える（今まで通り）", () => {
  setSep(false);
  const s = summarizeAudits(sRows as never, { now: NOW, sinceMs: 24 * 3600_000 });
  assert.equal(s.finished, 2);
  assert.equal(s.loop_lost, undefined);
  assert.equal(s.finish_rate, 67);
});
ok("集計 on: 別に数え・完走にも止まりにも入れず分母から外す", () => {
  setSep(true);
  const s = summarizeAudits(sRows as never, { now: NOW, sinceMs: 24 * 3600_000 });
  assert.equal(s.loop_lost, 1);
  assert.equal(s.finished, 1);
  assert.equal(s.abandoned, 1);
  assert.equal(s.finish_rate, 50);
  setSep(false);
});

// ── 1. 日ごとのまとめ ──
ok("日ごと off: 失敗に数える／on: 失敗にせず loop_lost に数え知らせる", () => {
  const rows = [{ created_at: new Date(T0).toISOString(), finished_at: new Date(T0 + 80 * MIN).toISOString(), site: "realpro", area_mode: "station", status: "finished", error: "loop_lost: x", error_kind: "loop_lost" }];
  setSep(false);
  assert.equal(isFailedRun(rows[0]), true);
  assert.equal(buildDailyDigest(rows).failed, 1);
  setSep(true);
  assert.equal(isFailedRun(rows[0]), false);
  const d = buildDailyDigest(rows);
  assert.equal(d.failed, 0);
  assert.equal(d.loop_lost, 1);
  assert.ok(d.alerts.some((a) => /裏が落ちて/.test(a)));
  setSep(false);
});

// ── 1. 見張りの当たり外れ ──
ok("見張り: on なら loop_lost は本当の異常に数えない（スタッフが直した回は今まで通り）", () => {
  const f = { severity: "bad", cause_key: "error:realpro:loop_lost", error_kind: "loop_lost", ageMs: 25 * 3600_000 };
  setSep(false);
  assert.equal(trulyAbnormal(f), true);
  setSep(true);
  assert.equal(trulyAbnormal(f), false);
  assert.equal(trulyAbnormal({ ...f, staffFixed: true }), true);
  assert.equal(trulyAbnormal({ severity: "warn", cause_key: "loop_lost:realpro:x", ageMs: 0 }), false);
  setSep(false);
});

// ── 2. 見回りを最後の進みから ──
const created = (agoMin: number) => new Date(NOW - agoMin * MIN).toISOString();
ok("最後の進み＝steps の at の最大（無ければ作成）", () => {
  assert.equal(lastProgressMs({ created_at: created(80), steps: [{ at: NOW - 70 * MIN }, { at: NOW - 75 * MIN }] }, NOW), NOW - 70 * MIN);
  assert.equal(lastProgressMs({ created_at: created(80), steps: [] }, NOW), NOW - 80 * MIN);
  assert.equal(lastProgressMs({ created_at: created(80), steps: [{ at: NOW + 99 * MIN }] }, NOW), NOW); // 未来の at は今で抑える
});
ok("off（作成から）: 作成から76分なら最後の進みが10分前でも切る（今まで通り）", () => {
  assert.equal(sweepShouldAbandon({ created_at: created(76), steps: [{ at: NOW - 10 * MIN }] }, NOW, 75, false), true);
});
ok("on: 正しく長い回（作成から56分まで進み、作成から80分＝最後の進みから24分）は切らない", () => {
  const r = { created_at: created(80), steps: [{ k: "a", at: NOW - 79 * MIN }, { k: "b", at: NOW - 24 * MIN }] };
  assert.equal(sweepShouldAbandon(r, NOW, 75, true), false);
});
ok("on: 作成から54分まで進んだ回も、最後の進みから75分たつまで切らない", () => {
  const r = { created_at: created(128), steps: [{ at: NOW - 128 * MIN + 54 * MIN }] }; // 最後の進みは74分前
  assert.equal(sweepShouldAbandon(r, NOW, 75, true), false);
  assert.equal(sweepShouldAbandon(r, NOW + 1 * MIN, 75, true), true);
});
ok("on: 本番の止まり（作成から5分で最後の段・作成から80分）は切る", () => {
  const r = { created_at: created(80), steps: [{ at: NOW - 75 * MIN }] };
  assert.equal(sweepShouldAbandon(r, NOW, 75, true), true);
});
ok("on: steps 無しの回は作成から（今まで通り）", () => {
  assert.equal(sweepShouldAbandon({ created_at: created(76), steps: null }, NOW, 75, true), true);
  assert.equal(sweepShouldAbandon({ created_at: created(60), steps: null }, NOW, 75, true), false);
});
ok("スイッチの名前（既定 off）", () => {
  delete process.env.SWEEP_FROM_LAST_STEP;
  assert.equal(sweepFromLastStepOn(), false);
  assert.equal(sweepFromLastStepOn({ SWEEP_FROM_LAST_STEP: "on" }), true);
});

// ── 3. merge-pdfs の時間の内訳 ──
ok("時間の内訳: 段ごとの ms と total・同じ段は足す", async () => {
  let t = 1000;
  const timer = createMergePdfsTimer(() => t);
  t += 300; timer.add("fetch_pdfs", 300);
  timer.add("fetch_pdfs", 200);
  timer.add("line", -5); // 負は捨てる
  t += 500;
  const s = timer.snapshot();
  assert.equal(s.fetch_pdfs, 500);
  assert.equal(s.line, undefined);
  assert.equal(s.total, 800);
  const L = JSON.parse(timer.line({ outcome: "x" }));
  assert.equal(L.tag, "merge-pdfs:timing");
  assert.equal(L.outcome, "x");
});

// ── 4. ?id= の会話の絞り ──
ok("親がいれば親の分だけ足す・本人だけなら足さない・重ねない", () => {
  assert.deepEqual(parentConvIdsToFetch([{ id: "c1", parent_customer_id: "p1" }], ["c1"]), ["p1"]);
  assert.deepEqual(parentConvIdsToFetch([{ id: "c1", parent_customer_id: null }], ["c1"]), []);
  assert.deepEqual(parentConvIdsToFetch([{ id: "c1", parent_customer_id: "c1" }], ["c1"]), []);
  assert.deepEqual(parentConvIdsToFetch([], ["c1"]), []);
});

(async () => {
  const timer = createMergePdfsTimer();
  const v = await timer.time("merge", async () => 7);
  assert.equal(v, 7);
  assert.ok(typeof timer.snapshot().merge === "number");
  n++; console.log("OK time() は値を返し段を測る");
  console.log(`\n${n} 通り OK`);
})();
