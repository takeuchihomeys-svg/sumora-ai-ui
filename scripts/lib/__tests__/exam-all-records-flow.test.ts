// scripts/lib/__tests__/exam-all-records-flow.test.ts — 部品⑤の物差しの行 exam_from_all_records（台帳 #1835・統括役 12/26 21時台）
// 実行: npx tsx scripts/lib/__tests__/exam-all-records-flow.test.ts
import assert from "node:assert/strict";
import { examFromAllRecordsVerdict, EXAM_ALL_RECORDS_FIRST_DUE, EXAM_ALL_RECORDS_MIN_N, EXAM_ALL_RECORDS_FRESH_H, EXAM_ALL_RECORDS_NIGHT_GAP_DAYS, type ExamAllRecordsFact } from "../exam-all-records-flow";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS, judgeFlow, type FlowFacts } from "../improve-flow-bottlenecks";
import { WINDOW_MIN_N, SOLVE_FRESH_H, SOLVE_NIGHT_GAP_DAYS, type SolveFlowFact } from "../owner-window-ahead";
import { SOLVE_STALE_H } from "../full-record-solve";
import { stallTypeOf } from "../stall-types";
import { RESEARCH_CHECKS, researchFlowId } from "../research-checks-canon";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const at = (s: string) => Date.parse(`2026-${s.replace(" ", "T")}:00+09:00`); // "12-26 21:50" JST
const H = 3_600_000;
const K = "exam_from_all_records";
/** 要約がそろった形（12/28 の朝・120番の晩の後の見込み） */
const ready = (nowMs: number, o: Partial<SolveFlowFact> = {}): SolveFlowFact => ({ at: new Date(nowMs - 5 * H).toISOString(), solved: 130, rows: 140, lastNight: "2026-12-27", textN: 84, textPct: 61.9, routeN: 128, missKeys: 31, worseKeys: 0, ...o });
const F = (today: string, solve: SolveFlowFact | null): ExamAllRecordsFact => ({ today, solve });

t("12/26 21:50 の本番: 要約がまだ無い＝最初の夜の回の次の回待ち（？）・12/27 の正午を過ぎても無ければ赤（持ち主が止まっている）", () => {
  const v = examFromAllRecordsVerdict(F("2026-12-26", null), at("12-26 21:50"));
  assert.equal(v.state, "unknown"); assert.equal(v.stall, "wait_next_run");
  assert.ok(v.why.includes("次の回待ち") && v.why.includes("12/27 の朝に見る"), v.why);
  assert.equal(examFromAllRecordsVerdict(F("2026-12-27", null), at("12-27 11:59")).state, "unknown");
  const late = examFromAllRecordsVerdict(F("2026-12-27", null), at("12-27 12:01"));
  assert.equal(late.state, "bad"); assert.equal(late.stall, "owner_stalled");
  assert.ok(late.why.includes("一度も出ていない"), late.why);
  assert.equal(EXAM_ALL_RECORDS_FIRST_DUE, "2026-12-27");
});

t("新しく番の数も足りる＝緑（文・一手・解いた番・最後の晩を理由の文に）", () => {
  const now = at("12-28 08:00");
  const v = examFromAllRecordsVerdict(F("2026-12-28", ready(now)), now);
  assert.equal(v.state, "ok", v.why);
  assert.equal(v.why, "全部の記録の物差し: 文 61.9%（84番）・一手 128番・解いた番 130・最後の晩 2026-12-27");
  assert.equal(v.stall, undefined);
});

t("番の数が線に届かない＝赤（数が線に届かない）: 10番の晩だけの朝・一手だけ足りない形の崩れも赤・ちょうど 30 は緑", () => {
  const now = at("12-27 08:00");
  const thin = examFromAllRecordsVerdict(F("2026-12-27", ready(now, { solved: 10, rows: 10, lastNight: "2026-12-26", textN: 7, textPct: 57.1, routeN: 10 })), now);
  assert.equal(thin.state, "bad"); assert.equal(thin.stall, "below_line");
  assert.ok(thin.why.includes("番の数が線に届かない（文 7/30番・一手 10/30番｜文 57.1%（7番）・一手 10番・解いた番 10・最後の晩 2026-12-26）"), thin.why);
  const routeOnly = examFromAllRecordsVerdict(F("2026-12-27", ready(now, { textN: 40, routeN: 12 })), now);
  assert.equal(routeOnly.state, "bad"); assert.ok(routeOnly.why.includes("一手 12/30番") && !routeOnly.why.includes("文 40/30番"), routeOnly.why);
  assert.equal(examFromAllRecordsVerdict(F("2026-12-27", ready(now, { textN: 30, routeN: 30 })), now).state, "ok");
  assert.equal(examFromAllRecordsVerdict(F("2026-12-27", ready(now, { textN: 29, routeN: 30 })), now).state, "bad");
});

t("回し始めた物差しが止まった・数えるだけで行が無い＝赤（持ち主が止まっている）・線は窓の見張りと同じ（48時間・2日）", () => {
  const now = at("12-29 09:00");
  const stale = examFromAllRecordsVerdict(F("2026-12-29", ready(now, { at: new Date(now - 49 * H).toISOString(), lastNight: "2026-12-28" })), now);
  assert.equal(stale.state, "bad"); assert.equal(stale.stall, "owner_stalled"); assert.ok(stale.why.includes("要約が古い（49時間前"), stale.why);
  assert.equal(examFromAllRecordsVerdict(F("2026-12-29", ready(now, { at: new Date(now - 48 * H).toISOString(), lastNight: "2026-12-28" })), now).state, "ok", "ちょうど 48時間は新しい");
  const stalled = examFromAllRecordsVerdict(F("2026-12-29", ready(now, { lastNight: "2026-12-26" })), now);
  assert.equal(stalled.state, "bad"); assert.ok(stalled.why.includes("解いた行が増えていない（最後の晩 2026-12-26＝3日前"), stalled.why);
  assert.equal(examFromAllRecordsVerdict(F("2026-12-29", ready(now, { lastNight: "2026-12-27" })), now).state, "ok", "2日前は線の内");
  const noRows = examFromAllRecordsVerdict(F("2026-12-29", ready(now, { solved: 0, rows: 12 })), now);
  assert.equal(noRows.state, "bad"); assert.ok(noRows.why.includes("数えるだけで行が無い"), noRows.why);
  const noText = examFromAllRecordsVerdict(F("2026-12-29", ready(now, { textN: 0, textPct: null })), now);
  assert.equal(noText.state, "bad"); assert.ok(noText.why.includes("文の判定 0"), noText.why);
  const badAt = examFromAllRecordsVerdict(F("2026-12-29", ready(now, { at: null })), now);
  assert.equal(badAt.state, "bad", "要約の時刻が読めない＝古いと読む（緑にしない）");
  assert.equal(EXAM_ALL_RECORDS_FRESH_H, SOLVE_FRESH_H); assert.equal(EXAM_ALL_RECORDS_FRESH_H, SOLVE_STALE_H, "書く側（full-record-solve）の古さの線と同じ");
  assert.equal(EXAM_ALL_RECORDS_NIGHT_GAP_DAYS, SOLVE_NIGHT_GAP_DAYS); assert.equal(EXAM_ALL_RECORDS_NIGHT_GAP_DAYS, 2);
  assert.equal(EXAM_ALL_RECORDS_MIN_N, WINDOW_MIN_N); assert.equal(EXAM_ALL_RECORDS_MIN_N, 30);
});

t("悪い入力: 集めていない・読めない・今日の日付が読めない＝？（緑にしない・赤にもしない）", () => {
  const now = at("12-28 08:00");
  assert.deepEqual(examFromAllRecordsVerdict(undefined, now), { state: "unknown", why: "読んでいない" });
  assert.equal(examFromAllRecordsVerdict(null, now).state, "unknown");
  const badDay = examFromAllRecordsVerdict(F("12/28", ready(now)), now);
  assert.equal(badDay.state, "unknown"); assert.ok(badDay.why.includes("今日の日付が読めない"), badDay.why);
});

// ── 流れの点検の行としての形 ──
const NOW = at("12-28 08:00");
const base = (o: Partial<FlowFacts>): FlowFacts => ({ nowMs: NOW, ...o } as FlowFacts);
const judgeK = (f: FlowFacts) => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K)!;
  const r = judgeFlow(f, [row]).find((x) => x.id === K)!;
  return r;
};
t("流れの点検の行: 部品⑤の名簿の行・台帳 #1835・読みは窓の見張りと同じ ownerWindow.solve・赤の止まりの型は判定が付ける", () => {
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === K);
  assert.ok(row, "exam_from_all_records の行が無い");
  assert.equal(row!.owner, "作業員W2"); assert.equal(row!.ledgerItem, 1835); assert.deepEqual(row!.kb, ["2c377b1d", "4b0a6d3c"]);
  assert.ok(row!.label.includes("30番以上") && row!.must.includes("48時間以内") && row!.must.includes("2日以内"), "決まりの文に線の数");
  const p5 = MECHANISM_PARTS.find((p) => p.no === "⑤")!;
  assert.ok(p5.rows.includes(K) && p5.ledger.includes(1835));
  assert.equal(IMPROVE_FLOW_BOTTLENECKS.filter((r) => r.id === K).length, 1);
  // 並び: 問題集の欄の行の後・研究の型の行（配列の最後）の前
  const ids = IMPROVE_FLOW_BOTTLENECKS.map((x) => x.id);
  assert.equal(ids.indexOf(K), ids.indexOf("problem_fields_reach") + 1, "問題集の欄の行の後");
  const researchIdx = ids.findIndex((id) => RESEARCH_CHECKS.some((c) => researchFlowId(c) === id));
  assert.ok(researchIdx < 0 || ids.indexOf(K) < researchIdx, "研究の型の行より前");
  // 読み: ownerWindow（窓の見張りと同じ1回の読み）
  assert.equal(judgeK(base({ ownerWindow: undefined })).state, "unknown");
  assert.equal(judgeK(base({ ownerWindow: null })).state, "unknown");
  const first = judgeK({ ...base({ ownerWindow: { today: "2026-12-26", daily: null, w28: null, solve: null } }), nowMs: at("12-26 21:50") });
  assert.equal(first.state, "unknown"); assert.equal(first.stall, "wait_next_run", "最初の数の前は次の回待ち（？）");
  const green = judgeK(base({ ownerWindow: { today: "2026-12-28", daily: null, w28: null, solve: ready(NOW) } }));
  assert.equal(green.state, "ok", "窓の日ごとの行が読めなくても（daily null）物差しの行は判定できる");
  const thin = judgeK(base({ ownerWindow: { today: "2026-12-28", daily: [], w28: null, solve: ready(NOW, { textN: 7, routeN: 10 }) } }));
  assert.equal(thin.state, "bad"); assert.equal(thin.ledgerItem, 1835);
  assert.equal(stallTypeOf(thin), "below_line");
  const stalled = judgeK(base({ ownerWindow: { today: "2026-12-28", daily: [], w28: null, solve: ready(NOW, { lastNight: "2026-12-24" }) } }));
  assert.equal(stalled.state, "bad"); assert.equal(stallTypeOf(stalled), "owner_stalled", "型なしにしない");
});

console.log(`exam-all-records-flow ok ${ok}`);
