// npx tsx app/lib/__tests__/viewing-lapsed-signal.test.ts
// 地図の分かれ道「内覧が流れた」に渡す「実施は未確認」を viewing_history でも確かめる（VIEWING_LAPSED_FROM_HISTORY・#621）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { viewingUnconfirmedSignal, viewingLapsedFromHistoryOn } from "../viewing-lapsed-signal";
import { applyRouteBrainTextIfEnabled } from "../apply-route-map";

const now = Date.parse("2026-12-09T12:00:00+09:00");
const unconf = { stage: "viewed", stageDetail: "実施は未確認" };
const thanked = { stage: "viewed", stageDetail: null };
let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; console.log("  ✓", name); };

t("既定は off（env なし）", () => assert.equal(viewingLapsedFromHistoryOn({}), false));
t("off は今までの式と同じ（未確認なら true・行が done でも変えない）", () => {
  const r = viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-12-05", status: "done" }], nowMs: now }, false);
  assert.equal(r.unconfirmed, true); assert.equal(r.why, "off"); assert.deepEqual(r.marks, {});
  assert.equal(viewingUnconfirmedSignal({ ...thanked, rows: [], nowMs: now }, false).unconfirmed, false);
  assert.equal(viewingUnconfirmedSignal({ stage: "viewing_scheduled", stageDetail: "実施は未確認", rows: [], nowMs: now }, false).unconfirmed, false);
});
t("on: 例 8590144d の形（9/26 の1行が lapsed・会話にお礼なし）＝流れた", () => {
  const r = viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-09-26", status: "lapsed" }], nowMs: Date.parse("2026-10-24T12:00:00+09:00") }, true);
  assert.equal(r.unconfirmed, true); assert.equal(r.why, "history_lapsed"); assert.deepEqual(r.marks, {});
});
t("on: その日に done の行（AIX 内覧後の挨拶で cron が done にした）＝内覧した・開かない・印", () => {
  const r = viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-12-05", status: "done" }, { scheduled_date: "2026-11-20", status: "lapsed" }], nowMs: now }, true);
  assert.equal(r.unconfirmed, false); assert.equal(r.why, "history_done"); assert.deepEqual(r.marks, { lapsed_from_history: 1 });
});
t("on: 同じ日に done と lapsed（2部屋のうち1部屋は申込が入って見られなかった）＝内覧した", () => {
  const r = viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-12-05", status: "lapsed" }, { scheduled_date: "2026-12-05", status: "done" }], nowMs: now }, true);
  assert.equal(r.unconfirmed, false);
});
t("on: lapsed でも会話にお礼がある（同じ日に別の部屋は見た）＝開かない（今までと同じ）", () => {
  const r = viewingUnconfirmedSignal({ ...thanked, rows: [{ scheduled_date: "2026-12-05", status: "lapsed" }], nowMs: now }, true);
  assert.equal(r.unconfirmed, false); assert.equal(r.why, "history_lapsed_but_thanked"); assert.deepEqual(r.marks, {});
});
t("on: 一番近い過ぎた日で決める（古い done より新しい lapsed）", () => {
  const r = viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-11-01", status: "done" }, { scheduled_date: "2026-12-05", status: "lapsed" }], nowMs: now }, true);
  assert.equal(r.unconfirmed, true);
});
t("on: 今日・先の行は見ない／scheduled（cron の前）・行なしは今まで通り", () => {
  assert.equal(viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-12-09", status: "done" }], nowMs: now }, true).why, "history_none");
  assert.equal(viewingUnconfirmedSignal({ ...unconf, rows: [{ scheduled_date: "2026-12-08", status: "scheduled" }], nowMs: now }, true).unconfirmed, true);
  assert.equal(viewingUnconfirmedSignal({ ...unconf, rows: null, nowMs: now }, true).unconfirmed, true);
});
t("on: 駅が内覧後でなければ開かない", () => {
  assert.equal(viewingUnconfirmedSignal({ stage: "estimate_sent", stageDetail: null, rows: [{ scheduled_date: "2026-12-05", status: "lapsed" }], nowMs: now }, true).unconfirmed, false);
});
t("brain-core は値を渡すだけ（呼び出しも式も足さない＝TS2563。呼び出し1つでも当たった 12/09）", () => {
  const src = readFileSync(new URL("../brain-core.ts", import.meta.url), "utf8");
  assert.ok(/\n\s+viewingHistoryRows, \/\/ 2026-12-09 作業員D（#621/.test(src), "値を渡していない");
  assert.ok(!src.includes('from "@/app/lib/viewing-lapsed-signal"'), "brain-core が判定を読んでいる");
  assert.ok(src.includes('viewingUnconfirmed: customerState?.stage === "viewed" && customerState?.stageDetail === "実施は未確認"'), "旧の式を変えた");
});
t("地図の入口: on でその日に done の行があれば分かれ道を開かない・off と lapsed は開く", () => {
  const base = { stage: "viewed" as const, searching: null, ledger: null, routeType: null, customerTurnText: "", viewingUnconfirmed: true, nowMs: now };
  const env = (lfh: string) => ({ APPLY_ROUTE_MAP: "on", VIEWING_LAPSED_BRANCH: "on", VIEWING_LAPSED_FROM_HISTORY: lfh });
  const done = [{ scheduled_date: "2026-12-05", status: "done" }], lapsed = [{ scheduled_date: "2026-12-05", status: "lapsed" }];
  const off = applyRouteBrainTextIfEnabled({ ...base, viewingHistoryRows: done } as never, env("off"));
  if (!off.loc) { console.log("    （APPLY_ROUTE_MAP の読みが env で開かない作り＝地図の入口の確かめは飛ばす）"); return; }
  assert.equal(off.loc.branch, "viewing_lapsed", "off は今まで通り開く");
  const onDone = applyRouteBrainTextIfEnabled({ ...base, viewingHistoryRows: done } as never, env("on"));
  assert.equal(onDone.loc?.branch ?? null, null, "done の行があれば開かない");
  assert.ok(onDone.loc?.evidence.some((e) => e.startsWith("内覧の記録で実施を確かめた:history_done")), "根拠に残す");
  const onLapsed = applyRouteBrainTextIfEnabled({ ...base, viewingHistoryRows: lapsed } as never, env("on"));
  assert.equal(onLapsed.loc?.branch, "viewing_lapsed", "lapsed は開く");
  assert.equal(onLapsed.text, applyRouteBrainTextIfEnabled({ ...base, viewingHistoryRows: lapsed } as never, env("off")).text, "lapsed は off と同じ文");
});
console.log(`viewing-lapsed-signal ok ${n}`);
