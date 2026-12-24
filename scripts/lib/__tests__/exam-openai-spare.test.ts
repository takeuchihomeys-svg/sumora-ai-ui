// 2026-12-25 作業員W2（台帳 #1680・KB 061d883d）: 試験に回せる OpenAI の余りの関所（純関数）の試験
//   余りの見込み＝枠×0.95−今の使用−区切りの終わりまでの本番と裏の比べの見込み・1晩の上限＝余り÷残りの晩・影の止まる線に届いたら回さない・見張りの1行
// 実行: npx tsx scripts/lib/__tests__/exam-openai-spare.test.ts（LLM も DB も使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decideExamSpare, nightStartMsOf, spareProblemsOf, examSpareStopAtUsd, examSpareVerdict, spareModeOf, spareOn, realPartUsd, splitSpareCalls, spareTakenOf, spareChildLeftAfter, SPARE_PER_CALL_USD_DEFAULT, SPARE_CALLS_PER_PROBLEM, type SpareFacts, type SpareRunLine } from "../exam-openai-spare";
import { OPENAI_STOP_GAP_DEFAULT, openaiStopAtUsdFor } from "../../../app/lib/budget-over-line";
import { shadowOpenaiStopAtUsd } from "../../../app/lib/provider-shadow";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; } };
const NOW = Date.parse("2026-12-25T01:00:00+09:00");
// 12/25 の本当の数に近い形: 区切り 12/10〜1/10・記録 $53.67・影 1,028回の記録なし（W1 の見積もり $84.68〜$222.65）
const calls = Array.from({ length: 200 }, (_, i) => ({ atMs: NOW - (i + 1) * 3_000_000, usd: i % 2 === 0 ? 0.057 : 0.05 }));
const base: SpareFacts = {
  nowMs: NOW, periodStartMs: Date.parse("2026-12-10T00:00:00+09:00"), periodEndMs: Date.parse("2027-01-10T00:00:00+09:00"),
  allowanceUsd: 500, stopShare: 0.95, baseUsd: 0, baseAtMs: Date.parse("2026-12-10T00:00:00+09:00"),
  recordedUsd: 53.67, shadowUnrecorded: { n: 1028, lowUsd: 84.68, highUsd: 222.65 },
  recorded7dUsd: 30, shadowUnrecorded7d: { n: 478, lowUsd: 39.4, highUsd: 103.5 },
  examCalls7d: calls, examTonightUsd: 0, skipped: null,
};
const exam7 = calls.reduce((a, c) => a + c.usd, 0);

t("既定（影の見積もりは幅の高い方）: 余りの見込みが無ければ回さない", () => {
  const d = decideExamSpare(base, {});
  assert.equal(d.est, "high");
  assert.equal(d.hold, true); assert.equal(d.apply, false); assert.equal(d.maxCalls, 0);
  assert.equal(d.why, "余りの見込みが無い");
  assert.ok(Math.abs(d.usedUsd! - (53.67 + 222.65)) < 1e-9);
  assert.ok(Math.abs(d.burnPerDayUsd! - (30 - exam7 + 103.5) / 7) < 1e-9, "1日あたりは試験の分を除く");
  assert.ok(d.spareUsd! < 0);
  assert.match(d.line, /回さない（余りの見込みが無い）/);
});
t("幅の低い方: 余りを残りの晩で割った今夜の上限を、1回の $ で割った回数まで", () => {
  const d = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, false); assert.equal(d.apply, true);
  const used = 53.67 + 84.68, burn = (30 - exam7 + 39.4) / 7, days = (base.periodEndMs - NOW) / 86_400_000;
  const spare = 500 * 0.95 - used - burn * days;
  assert.ok(Math.abs(d.spareUsd! - spare) < 1e-6);
  assert.equal(d.nightsLeft, Math.ceil(days));
  assert.ok(Math.abs(d.nightCapUsd - spare / Math.ceil(days)) < 1e-6);
  assert.equal(d.perCallFrom, "exam_p75"); assert.equal(d.perCallUsd, 0.057);
  assert.equal(d.maxCalls, Math.floor(d.nightCapUsd / 0.057));
  assert.match(d.line, /回数 \d+$/);
});
t("数えるだけ（EXAM_OPENAI_SPARE_GATE=shadow）: 数は出すが回数は使わない", () => {
  const d = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_GATE: "shadow" });
  assert.equal(d.mode, "shadow"); assert.equal(d.hold, false); assert.equal(d.apply, false); assert.ok(d.maxCalls > 0);
  assert.match(d.line, /数えるだけ/);
});
t("今の使用が試験の線（W1 #1679 の試験の線 $450）に届いたら回さない", () => {
  const d = decideExamSpare({ ...base, recordedUsd: 370 }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, true); assert.match(d.why!, /試験の線 \$450\.00/); assert.match(d.why!, /止める順 裏の比べ→試験→本番/);
  assert.ok(Math.abs(d.stopAtUsd! - 450) < 1e-9);
});
t("今夜の試験の OpenAI が今夜の上限に届いたら回さない", () => {
  const d0 = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  const d = decideExamSpare({ ...base, examTonightUsd: d0.nightCapUsd + 0.01 }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, true); assert.equal(d.why, "今夜の上限を使い切った"); assert.equal(d.maxCalls, 0);
});
t("1晩の上限（EXAM_OPENAI_SPARE_NIGHT_MAX_USD）・1回の $ の既定と指定", () => {
  const d = decideExamSpare({ ...base, examCalls7d: calls.slice(0, 5) }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "5" });
  assert.equal(d.nightCapUsd, 5); assert.equal(d.perCallFrom, "default"); assert.equal(d.perCallUsd, SPARE_PER_CALL_USD_DEFAULT);
  assert.equal(d.maxCalls, Math.floor(5 / SPARE_PER_CALL_USD_DEFAULT));
  const d2 = decideExamSpare({ ...base, examCalls7d: [] }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "5", EXAM_OPENAI_SPARE_PER_CALL_USD: "0.05" });
  assert.equal(d2.perCallUsd, 0.05); assert.equal(d2.maxCalls, 100);
});
t("管理画面の額（base）があれば、その額＋その後の記録で数える", () => {
  const d = decideExamSpare({ ...base, baseUsd: 150, recordedUsd: 5, shadowUnrecorded: { n: 0, lowUsd: 0, highUsd: 0 } }, {});
  assert.ok(Math.abs(d.usedUsd! - 155) < 1e-9);
  assert.match(d.line, /管理画面の額 \$150\.00/);
});
t("読めない・読まなかった・枠が分からない時は回さない（推測で数えない）", () => {
  assert.equal(decideExamSpare({ ...base, skipped: "昼（JST 9〜22時）は余りを数えない" }, {}).why, "昼（JST 9〜22時）は余りを数えない");
  assert.equal(decideExamSpare({ ...base, recordedUsd: null }, {}).why, "OpenAI の使用額を読めない");
  assert.equal(decideExamSpare({ ...base, examCalls7d: null }, {}).why, "OpenAI の使用額を読めない");
  assert.match(decideExamSpare({ ...base, shadowUnrecorded7d: null }, {}).why!, /影の記録の無い回の見積もり/);
  assert.match(decideExamSpare({ ...base, allowanceUsd: 0 }, {}).why!, /枠が分からない/);
  for (const d of [decideExamSpare({ ...base, recordedUsd: null }, {}), decideExamSpare({ ...base, skipped: "x" }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" })]) { assert.equal(d.maxCalls, 0); assert.equal(d.apply, false); }
});
t("今夜の始めは JST の12時で切る（exam-cost-daily の晩と同じ）", () => {
  assert.equal(nightStartMsOf(NOW), Date.parse("2026-12-24T12:00:00+09:00"));
  assert.equal(nightStartMsOf(Date.parse("2026-12-25T13:00:00+09:00")), Date.parse("2026-12-25T12:00:00+09:00"));
  assert.equal(nightStartMsOf(Date.parse("2026-12-25T12:00:00+09:00")), Date.parse("2026-12-25T12:00:00+09:00"));
});
t("網に当たる問題のうち余りで測れる見込み", () => {
  assert.equal(spareProblemsOf(SPARE_CALLS_PER_PROBLEM * 2 * 5, 2), 5);
  assert.equal(spareProblemsOf(3, 1), 0); assert.equal(spareProblemsOf(-1, 1), 0); assert.equal(spareProblemsOf(8, 0), 2);
});
t("試験の線: 正本は budget-over-line.openaiStopAtUsdFor（W1 #1679・枠×(0.95−0.05)＝$450）・EXAM_OPENAI_STOP_GAP で変える・影の線以上・本番の線より下", () => {
  const near = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
  near(examSpareStopAtUsd(500, 0.95, {}), 500 * (0.95 - OPENAI_STOP_GAP_DEFAULT.exam));
  near(examSpareStopAtUsd(500, 0.95, {}), 450);
  for (const env of [{}, { EXAM_OPENAI_STOP_GAP: "0.08" }, { EXAM_OPENAI_STOP_GAP: "0.3" }]) assert.equal(examSpareStopAtUsd(500, 0.95, env), openaiStopAtUsdFor("exam", { allowanceUsd: 500, stopShare: 0.95 }, env), "本番の道の歯止めと同じ線（2か所で別の線を持たない）");
  near(examSpareStopAtUsd(500, 0.95, { EXAM_OPENAI_STOP_GAP: "0.10" }), 425);
  near(examSpareStopAtUsd(500, 0.95, { EXAM_OPENAI_STOP_GAP: "0.9" }), 450); // 範囲の外の値は使わない
  near(examSpareStopAtUsd(500, 0.95, { EXAM_OPENAI_STOP_GAP: "0.3" }), 425); // 影の線（$425）より下にはしない（止める順 裏の比べ→試験→本番）
  assert.ok(examSpareStopAtUsd(500, 0.95, {})! >= shadowOpenaiStopAtUsd({ allowanceUsd: 500, stopShare: 0.95 }, {})! - 1e-9, "影の線以上");
  assert.ok(examSpareStopAtUsd(500, 0.95, {})! < 500 * 0.95, "本番の線より下");
  assert.equal(examSpareStopAtUsd(0, 0.95, {}), null);
});
t("スイッチと関所の形", () => {
  assert.equal(spareOn({ EXAM_OPENAI_SPARE: "on" }), true); assert.equal(spareOn({}), false); assert.equal(spareOn({ EXAM_OPENAI_SPARE: "1" }), false);
  assert.equal(spareModeOf({}), "on"); assert.equal(spareModeOf({ EXAM_OPENAI_SPARE_GATE: "shadow" }), "shadow"); assert.equal(spareModeOf({ EXAM_OPENAI_SPARE_GATE: "OFF" }), "off");
});

// 見張り（流れの点検の exam_openai_spare）
const run = (o: Partial<SpareRunLine>): SpareRunLine => ({ at: "2026-12-24T17:00:00Z", route: "script:brain-exam-rt-on-1225", blockedScreening: 0, openaiCalls: 0, openaiUsd: 0, spareOn: false, spareTaken: null, spareMax: null, ...o });
t("見張り: 読んでいない＝？・記録が無い＝？・48時間の試験が無い＝？", () => {
  assert.equal(examSpareVerdict(undefined, NOW).state, "unknown");
  assert.equal(examSpareVerdict(null, NOW).state, "unknown");
  assert.equal(examSpareVerdict({ runs: [run({ at: "2026-12-20T00:00:00Z", blockedScreening: 9 })], gates: [] }, NOW).state, "unknown");
});
t("見張り: 審査の事情で止まった呼び出しが 0＝緑", () => {
  const v = examSpareVerdict({ runs: [run({}), run({ openaiCalls: 3 })], gates: [] }, NOW);
  assert.equal(v.state, "ok"); assert.match(v.why, /止まった呼び出し 0・OpenAI 3回/);
});
t("見張り: 止まったのに余りの道が off＝赤（12/23 の 88回の形）", () => {
  const v = examSpareVerdict({ runs: [run({ blockedScreening: 44 }), run({ blockedScreening: 44, route: "script:brain-exam-rt-main-1225" })], gates: [] }, NOW);
  assert.equal(v.state, "bad"); assert.match(v.why, /止まった呼び出し 88/); assert.match(v.why, /余りの道が off/);
});
t("見張り: 余りの上限の内なのに止まった＝赤（道の抜け）・上限まで使って止まった＝緑", () => {
  const leak = examSpareVerdict({ runs: [run({ blockedScreening: 2, spareOn: true, spareTaken: 3, spareMax: 50 })], gates: [] }, NOW);
  assert.equal(leak.state, "bad"); assert.match(leak.why, /道の抜け/);
  const full = examSpareVerdict({ runs: [run({ blockedScreening: 2, spareOn: true, spareTaken: 50, spareMax: 50 })], gates: [{ at: "2026-12-24T16:30:00Z", label: "x", mode: "on", hold: false, why: null, spareUsd: 120, nightCapUsd: 7.5, maxCalls: 50 }] }, NOW);
  assert.equal(full.state, "ok"); assert.match(full.why, /関所: 50回/);
  const held = examSpareVerdict({ runs: [run({ blockedScreening: 2, spareOn: true, spareTaken: 0, spareMax: 0 })], gates: [{ at: "2026-12-24T16:30:00Z", label: "x", mode: "on", hold: true, why: "余りの見込みが無い", spareUsd: -80, nightCapUsd: 0, maxCalls: 0 }] }, NOW);
  assert.equal(held.state, "ok"); assert.match(held.why, /回さない＝余りの見込みが無い/);
});

t("晩の上限の数え: 済んだ依頼の費用から OpenAI の分を引く（読めなければ元のまま・無ければ null）", () => {
  assert.equal(realPartUsd("$1.250", "$0.800"), 0.45);
  assert.equal(realPartUsd("$0.321", null), 0.321);
  assert.equal(realPartUsd(0.5, "$0.700"), 0, "引きすぎは 0（負にしない）");
  assert.equal(realPartUsd(undefined, "$0.1"), null);
  assert.equal(realPartUsd("", null), null);
  assert.equal(realPartUsd("?", "$0.1"), "?", "読めない費用は元のまま（budgetUsdOf の前からの扱いのまま）");
  assert.equal(realPartUsd("$1.0", "?"), "$1.0", "読めない OpenAI は引かない（多めに数える側）");
});

// 2026-12-25 W2: 前（main）を作る子は塊ごとに別の process（回数の数えが別）＝親が子の取り分を持ち、使った分を引いて渡す（合わせて関所の回数を超えない）
t("回数の分け方: 前（main）を作る時は半分ずつ・作らない時は全部今の回・子の使った分を引く（分からなければ 0）", () => {
  assert.deepEqual(splitSpareCalls(41, true), { mine: 21, child: 20 });
  assert.deepEqual(splitSpareCalls(41, false), { mine: 41, child: 0 });
  assert.deepEqual(splitSpareCalls(0, true), { mine: 0, child: 0 });
  assert.deepEqual(splitSpareCalls(-3, true), { mine: 0, child: 0 });
  assert.deepEqual(splitSpareCalls(Number.NaN, true), { mine: 0, child: 0 });
  const lines = [{ route: "script:brain-exam-a-r1", spareTaken: 3 }, { route: "script:brain-exam-a-r2", spareTaken: 5 }, { route: "script:brain-exam-a-r1", spareTaken: 4 }, { route: "script:brain-exam-a-r3", spareTaken: null }];
  assert.equal(spareTakenOf(lines, "script:brain-exam-a-r1"), 4, "同じ子の新しい行");
  assert.equal(spareTakenOf(lines, "script:brain-exam-a-r9"), null);
  assert.equal(spareTakenOf(lines, "script:brain-exam-a-r3"), null);
  assert.equal(spareChildLeftAfter(20, 7), 13);
  assert.equal(spareChildLeftAfter(20, null), 0, "使った回数が分からない子の後は渡さない（多めに数える側）");
  assert.equal(spareChildLeftAfter(5, 9), 0);
  // 塊が3つでも合わせて子の取り分を超えない
  let left = splitSpareCalls(40, true).child; let used = 0;
  for (const want of [15, 15, 15]) { const take = Math.min(want, left); used += take; left = spareChildLeftAfter(left, take); }
  assert.ok(used <= 20, String(used));
});
t("brain-exam の作り: 関所は前（main）を作る前に1回・子は関所を通さず親の取り分・子の env は残りだけ（2回通すと回数が倍になる）", () => {
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8");
  const gate = src.indexOf("runExamSpareGate(sb"), prep = src.indexOf("const go = await prepareMainBaseline()");
  assert.ok(gate > 0 && prep > 0 && gate < prep, "関所が前（main）を作る前にある");
  assert.equal(src.split("runExamSpareGate(").length - 1, 1, "関所を通す所は1つ");
  const block = src.slice(Math.max(0, gate - 1500), gate); // 関所の直前（同じ塊の中の子の分かれ道）
  assert.ok(/BRAIN_EXAM_BASELINE_CHILD === "1"/.test(block), "前（main）を作る子は関所を通さない");
  assert.ok(/\.\.\.spareEnv, LLM_CASSETTE_ENV_FP/.test(src), "子の env に取り分の残り（spareEnv）を渡す");
  assert.ok(/spareChildLeftAfter\(spareChildLeft, used\)/.test(src), "子の使った分を引く");
});
console.log(`exam-openai-spare ok ${ok}`);
