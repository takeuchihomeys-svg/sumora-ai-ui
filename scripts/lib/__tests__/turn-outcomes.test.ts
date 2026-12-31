// scripts/lib/__tests__/turn-outcomes.test.ts — 番ごとの行き先の印と印の揺れ（#1726・W1 #1727 も読む・LLM 0・DB 0）
import assert from "node:assert/strict";
import { OUTCOME_WINDOW_H, labelNoiseOf, nearActsOf, turnOutcomeOf, type OutcomeTurn } from "../turn-outcomes";

let pass = 0, fail = 0;
const t = (name: string, f: () => void) => { try { f(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${(e as Error).message}`); } };
const H = 3_600_000, D = 86_400_000;
const at = "2026-11-01T03:00:00.000Z"; // JST 11/01 12:00
const atMs = Date.parse(at);
const snapFar = atMs + 60 * D, snapNear = atMs + 2 * H;

t("24時間の返事: 返事が 24時間の内＝陽・窓が閉じて返事なし＝陰・窓が閉じていない＝まだ（陽が見えていれば陽）", () => {
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: 3 }, {}, snapFar).reply24, true);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: 30 }, {}, snapFar).reply24, false);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: null }, {}, snapFar).reply24, false);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: null }, {}, snapNear).reply24, null);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: 1 }, {}, snapNear).reply24, true);
});
t("止まり（7日返事なし）: 返事が7日の内なら陰・無くて窓が閉じたら陽・閉じていなければまだ", () => {
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: 100 }, {}, snapFar).stop7, false);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: 200 }, {}, snapFar).stop7, true);
  assert.equal(turnOutcomeOf({ conv: "c", at, nextCustH: null }, {}, atMs + 3 * D).stop7, null);
  assert.equal(OUTCOME_WINDOW_H.stop7, 168);
});
t("14日の内覧: 表の next が内覧で14日の内・または節目の日が番の日より後で14日の内（同じ日は数えない）", () => {
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "内覧", h: 100 } }, {}, snapFar).viewing14, true);
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "内覧", h: 400 } }, {}, snapFar).viewing14, false);
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "申込", h: 50 } }, { viewing: "2026-11-05" }, snapFar).viewing14, true);
  assert.equal(turnOutcomeOf({ conv: "c", at }, { viewing: "2026-11-01" }, snapFar).viewing14, false, "同じ日は時刻が分からない");
  assert.equal(turnOutcomeOf({ conv: "c", at }, { viewing: "2026-11-20" }, snapFar).viewing14, false, "19日後");
  assert.equal(turnOutcomeOf({ conv: "c", at }, {}, atMs + 5 * D).viewing14, null, "窓が閉じていない");
});
t("30日の申込: next が申込で30日の内・または節目の申込の日が30日の内", () => {
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "申込", h: 600 } }, {}, snapFar).apply30, true);
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "内覧", h: 30 } }, { applied: "2026-11-20" }, snapFar).apply30, true);
  assert.equal(turnOutcomeOf({ conv: "c", at, next: { kind: "内覧", h: 30 } }, { applied: "2026-12-20" }, snapFar).apply30, false);
  assert.equal(turnOutcomeOf({ conv: "c", at }, {}, atMs + 10 * D).apply30, null);
});
t("印の揺れ: 返信＋AIX の組・文の癖の書き手・押した記録の無い AIX・種類の分からない AIX・押した記録のある返信", () => {
  const base: OutcomeTurn = { conv: "c", at };
  assert.deepEqual(labelNoiseOf({ ...base, act: "aix:property_send", writerSrc: "device", moves: { sent_line: 1, pressed_aix: 1 } }), ["pair"]);
  assert.deepEqual(labelNoiseOf({ ...base, act: "reply:promise", writerSrc: "style", moves: { sent_line: 0, pressed_aix: 0 } }), ["style_writer"]);
  assert.deepEqual(labelNoiseOf({ ...base, act: "aix:unknown", writerSrc: "device", moves: { sent_line: 0, pressed_aix: 0 } }), ["aix_no_press", "aix_unknown"]);
  assert.deepEqual(labelNoiseOf({ ...base, act: "reply:answer", writerSrc: "device", moves: { sent_line: 0, pressed_aix: 1 } }), ["reply_with_press"]);
  assert.deepEqual(labelNoiseOf({ ...base, act: "reply:answer", writerSrc: "device", moves: { sent_line: 1, pressed_aix: 0 } }), []);
});
t("前後の手: 同じ会話の 72時間の内の前と後（自分は入れない・近い順・4つまで）", () => {
  const me: OutcomeTurn = { conv: "c", at, act: "reply:promise" };
  const xs: OutcomeTurn[] = [me,
    { conv: "c", at: new Date(atMs + 5 * H).toISOString(), act: "aix:property_check_result" },
    { conv: "c", at: new Date(atMs + 80 * H).toISOString(), act: "aix:viewing_invite" },
    { conv: "c", at: new Date(atMs - 2 * H).toISOString(), act: "reply:answer" }];
  const r = nearActsOf(me, xs, 72);
  assert.deepEqual(r.next, [{ act: "aix:property_check_result", h: 5 }]);
  assert.deepEqual(r.prev, [{ act: "reply:answer", h: 2 }]);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
