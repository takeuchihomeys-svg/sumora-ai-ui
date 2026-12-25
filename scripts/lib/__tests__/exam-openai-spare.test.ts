// 2026-12-25 作業員W2（台帳 #1680・KB 061d883d）: 試験に回せる OpenAI の余りの関所（純関数）の試験
//   余りの見込み＝枠×0.95−今の使用−区切りの終わりまでの本番と裏の比べの見込み・1晩の上限＝余り÷残りの晩・影の止まる線に届いたら回さない・見張りの1行
// 実行: npx tsx scripts/lib/__tests__/exam-openai-spare.test.ts（LLM も DB も使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decideExamSpare, nightStartMsOf, spareProblemsOf, examSpareStopAtUsd, examSpareVerdict, spareModeOf, spareOn, realPartUsd, SPARE_PER_CALL_USD_DEFAULT, SPARE_CALLS_PER_PROBLEM, assignSpareProblems, SPARE_CALLS_PER_REP_BRAIN, SPARE_CALLS_PER_REP_DRAFT, type SpareFacts, type SpareRunLine } from "../exam-openai-spare";
import { assignedSpareProblems, spareAssignMode, spareNowKeyOf, spareNowValue, spareProblemsEnvValue, sparePerRepMax, takeSpareProblemCall, spareProblemStats, resetSpareProblemStatsForTest, SPARE_PER_REP_MAX_DEFAULT } from "../../../app/lib/exam-spare-problem";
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

t("記録の1回あたりが無い形の事実（前の形）は幅の高い方: 余りの見込みが無ければ回さない", () => {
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
// 2026-12-26 作業員W2（#1680 ②・統括役 12/26 02時「12/25 からの記録の1回あたりで・幅の高い方をやめる」）
t("既定（12/26 から）: 影の記録の1回あたりがあれば、それで数える（幅の高い方をやめる）", () => {
  const f: SpareFacts = { ...base, shadowUnrecorded: { n: 1028, lowUsd: 84.68, highUsd: 222.65, recUsd: 110 }, shadowUnrecorded7d: { n: 478, lowUsd: 39.4, highUsd: 103.5, recUsd: 51 } };
  const d = decideExamSpare(f, {});
  assert.equal(d.est, "rec");
  assert.ok(Math.abs(d.usedUsd! - (53.67 + 110)) < 1e-9, `今の使用 ${d.usedUsd}`);
  assert.ok(Math.abs(d.burnPerDayUsd! - (30 - exam7 + 51) / 7) < 1e-9, "1日あたりも記録の1回あたり");
  assert.match(d.line, /〈記録の1回あたり〉/);
  const h = decideExamSpare(f, { EXAM_OPENAI_SPARE_SHADOW_EST: "high" });
  assert.equal(h.est, "high"); assert.ok(Math.abs(h.usedUsd! - (53.67 + 222.65)) < 1e-9, "名指しの high は今まで通り");
  assert.doesNotMatch(h.line, /記録が少なく/);
  assert.equal(decideExamSpare(f, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" }).est, "low");
});
t("記録の1回あたりが片方の窓で出せない時は幅の高い方に戻す（安く数えない）・記録の無い回が 0 の窓は 0", () => {
  const f: SpareFacts = { ...base, shadowUnrecorded: { n: 1028, lowUsd: 84.68, highUsd: 222.65, recUsd: 110 }, shadowUnrecorded7d: { n: 478, lowUsd: 39.4, highUsd: 103.5, recUsd: null } };
  const d = decideExamSpare(f, {});
  assert.equal(d.est, "high"); assert.ok(Math.abs(d.usedUsd! - (53.67 + 222.65)) < 1e-9);
  assert.match(d.line, /幅の高い方・記録の1回あたりは記録が少なく使えない/);
  const d0 = decideExamSpare({ ...base, shadowUnrecorded: { n: 0, lowUsd: 0, highUsd: 0 }, shadowUnrecorded7d: { n: 0, lowUsd: 0, highUsd: 0 } }, {});
  assert.equal(d0.est, "rec"); assert.ok(Math.abs(d0.usedUsd! - 53.67) < 1e-9);
  const bad = decideExamSpare({ ...base, shadowUnrecorded: { n: 5, lowUsd: 1, highUsd: 2, recUsd: Number.NaN }, shadowUnrecorded7d: { n: 5, lowUsd: 1, highUsd: 2, recUsd: 1 } }, {});
  assert.equal(bad.est, "high", "数でない recUsd は使わない");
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
t("見張り: 欄の欠けた行（古い版・途中で切れた行）は数えない・読める行が無ければ ？（NaN の緑と言わない・12/25 #1721 の点検で見つけた型）", () => {
  const atOnly = { at: "2026-12-24T17:00:00Z" } as unknown as SpareRunLine;
  const only = examSpareVerdict({ runs: [atOnly], gates: [] }, NOW);
  assert.equal(only.state, "unknown"); assert.match(only.why, /1行が読めない/); assert.ok(!only.why.includes("NaN"));
  const mixed = examSpareVerdict({ runs: [atOnly, run({ openaiCalls: 2 })], gates: [] }, NOW);
  assert.equal(mixed.state, "ok"); assert.match(mixed.why, /1回: 審査の事情で止まった呼び出し 0・OpenAI 2回（読めない行 1）/);
  const noRoute = examSpareVerdict({ runs: [{ ...run({ blockedScreening: 2, spareOn: true, spareTaken: 3, spareMax: 50 }), route: undefined as unknown as string }], gates: [] }, NOW);
  assert.equal(noRoute.state, "bad", "route の無い行でも投げずに赤（投げると流れの点検で ？ のまま）");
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
// 2026-12-25 W2（#1680 ③）: 問題ごとの名簿の回は「名簿の問題なのに止まった」だけが抜け（名簿の外の止まりは main と on で同じ＝回数の外）
t("見張り（問題ごと）: 名簿の外で止まった＝緑・名簿の問題なのに止まった＝赤・回数の道の形は名簿の回に当てない", () => {
  const outside = examSpareVerdict({ runs: [run({ blockedScreening: 6, spareOn: true, spareTaken: 20, spareMax: 0, spareMode: "problem", spareAssigned: 4, blockedAssigned: 0, spareCapped: 0 })], gates: [] }, NOW);
  assert.equal(outside.state, "ok", outside.why); assert.match(outside.why, /問題ごとの名簿の回 1（名簿の外で止まった＝余りの回数の外 6）/);
  const leak = examSpareVerdict({ runs: [run({ blockedScreening: 3, spareOn: true, spareTaken: 20, spareMax: 0, spareMode: "problem", spareAssigned: 4, blockedAssigned: 2, spareCapped: 2 })], gates: [] }, NOW);
  assert.equal(leak.state, "bad"); assert.match(leak.why, /名簿の問題（main と全部 on で同じ送り先）なのに網で止まった回 1/); assert.match(leak.why, /上限で断った 2/);
  // 回数の道（前の形）の「上限の内なのに止まった」は名簿の回に当てない（spareMax は 0 のまま・名簿の外で止まるのは抜けでない）
  const notCall = examSpareVerdict({ runs: [run({ blockedScreening: 2, spareOn: true, spareTaken: 0, spareMax: 50, spareMode: "problem", spareAssigned: 0, blockedAssigned: 0 })], gates: [] }, NOW);
  assert.equal(notCall.state, "ok", notCall.why);
});

// 2026-12-25 W2（#1680 ③・統括役 12/25 4時「審査の事情で止まる問題は問題ごとに決まった送り先（main と on で同じ）で OpenAI へ」）
t("名簿の決め: 網に当たる問題を順に・見込み（回×1回の答え×組）が関所の回数に収まる物だけ・収まらない物は飛ばして次・同じ入力なら同じ名簿", () => {
  const reps: Record<string, number> = { qa: 1, qb: 3, qc: 1 };
  const draft = new Set(["qb"]);
  const a = assignSpareProblems({ netIds: ["qa", "qb", "qc", "qa"], repsOf: (id) => reps[id] ?? 1, draftIds: draft, maxCalls: 2 * SPARE_CALLS_PER_REP_BRAIN * 2, groups: 2 });
  assert.deepEqual(a.ids, ["qa", "qc"], "qb（下書き×3回×2組）は収まらず飛ばす・qc は入る");
  assert.deepEqual(a.skipped, ["qb"]);
  assert.equal(a.estCalls, 2 * SPARE_CALLS_PER_REP_BRAIN * 2);
  assert.equal(a.netN, 3, "重なりは1つ");
  assert.match(a.line, /main と全部 on で同じ名簿/); assert.match(a.line, /網に当たる 3問のうち 2問を OpenAI で（qa,qc）/); assert.match(a.line, /回数の外 1（qb＝/);
  assert.deepEqual(assignSpareProblems({ netIds: ["qa", "qb", "qc"], repsOf: (id) => reps[id] ?? 1, draftIds: draft, maxCalls: 20, groups: 2 }), a, "同じ入力なら同じ名簿（main と全部 on で同じ）");
  const big = assignSpareProblems({ netIds: ["qa", "qb"], repsOf: (id) => reps[id] ?? 1, draftIds: draft, maxCalls: 1000, groups: 2 });
  assert.deepEqual(big.ids, ["qa", "qb"]); assert.equal(big.estCalls, 1 * SPARE_CALLS_PER_REP_BRAIN * 2 + 3 * SPARE_CALLS_PER_REP_DRAFT * 2);
  const none = assignSpareProblems({ netIds: ["qa"], maxCalls: 0, groups: 2 });
  assert.deepEqual(none.ids, []); assert.deepEqual(none.skipped, ["qa"]);
  assert.match(assignSpareProblems({ netIds: [], maxCalls: 50, groups: 1 }).line, /網に当たる問題 0＝名簿なし/);
  assert.match(assignSpareProblems({ netIds: ["qa"], maxCalls: 50, groups: 1 }).line, /この回の名簿/);
});
t("名簿の読み（app/lib/exam-spare-problem）: 名簿の回か・名簿の問題か・回の印・1回の答えの上限・数え", () => {
  assert.equal(spareAssignMode({}), false); assert.equal(spareAssignMode({ EXAM_OPENAI_SPARE_PROBLEMS: "-" }), true, "\"-\" も名簿の回（回数の道に戻らない）");
  assert.deepEqual([...assignedSpareProblems({ EXAM_OPENAI_SPARE_PROBLEMS: " q1, q2 ,-,," })], ["q1", "q2"]);
  assert.equal(spareProblemsEnvValue([]), "-"); assert.equal(spareProblemsEnvValue(["q2", "q1", "q2", "", "a,b", "c#1"]), "q2,q1");
  assert.equal(spareNowValue("q7", 2), "q7#2"); assert.equal(spareNowValue("q7", 0), "q7#1");
  const env = { EXAM_OPENAI_SPARE_PROBLEMS: "q1,q2", EXAM_OPENAI_SPARE_NOW: "q2#3" };
  assert.equal(spareNowKeyOf(env), "q2#3"); assert.equal(spareNowKeyOf({ ...env, EXAM_OPENAI_SPARE_NOW: "q9#1" }), null, "名簿の外");
  assert.equal(spareNowKeyOf({ EXAM_OPENAI_SPARE_NOW: "q2#3" }), null, "名簿の無い回");
  assert.equal(sparePerRepMax({}), SPARE_PER_REP_MAX_DEFAULT); assert.equal(sparePerRepMax({ EXAM_OPENAI_SPARE_PER_REP_MAX: "4" }), 4); assert.equal(sparePerRepMax({ EXAM_OPENAI_SPARE_PER_REP_MAX: "x" }), SPARE_PER_REP_MAX_DEFAULT);
  resetSpareProblemStatsForTest();
  const capEnv = { ...env, EXAM_OPENAI_SPARE_PER_REP_MAX: "2" };
  assert.deepEqual([takeSpareProblemCall(capEnv), takeSpareProblemCall(capEnv), takeSpareProblemCall(capEnv)], [true, true, false]);
  assert.equal(takeSpareProblemCall({ ...capEnv, EXAM_OPENAI_SPARE_NOW: "q2#4" }), true, "次の回は数え直す");
  assert.equal(takeSpareProblemCall({ ...capEnv, EXAM_OPENAI_SPARE_NOW: "q9#1" }), false, "名簿の外は使わない（上限にも数えない）");
  assert.deepEqual(spareProblemStats(), { calls: 3, reps: 2, problems: 1, capped: 1, blockedAssigned: 0 });
  resetSpareProblemStatsForTest();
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

// 2026-12-25 W2（#1680 ③）: 前（main）を作る子に回数を分けて渡す形はやめた（前との比べの回は余りを使わない＝取り置きが OpenAI の答えを見分けられない）
t("brain-exam の作り: 関所は前（main）を作る前に1回・前との比べの回と子は名簿 \"-\"・関所の回数はこの回の名簿に・回ごとに名簿の問題の印", () => {
  const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8").replace(/\r\n/g, "\n");
  const gate = src.indexOf("runExamSpareGate(sb"), prep = src.indexOf("const go = await prepareMainBaseline()");
  assert.ok(gate > 0 && prep > 0 && gate < prep, "関所が前（main）を作る前にある");
  assert.equal(src.split("runExamSpareGate(").length - 1, 1, "関所を通す所は1つ");
  const base = src.indexOf("if (BASELINE_MAIN || process.env.BRAIN_EXAM_BASELINE_CHILD === \"1\") {");
  assert.ok(base > 0 && base < gate, "前との比べの回と前を作る子の分かれ道が関所の前");
  assert.ok(/process\.env\[SPARE_PROBLEMS_ENV\] = SPARE_NONE;/.test(src.slice(base, base + 300)), "前との比べの回は名簿 \"-\"");
  assert.ok(/\{ \[SPARE_PROBLEMS_ENV\]: SPARE_NONE, EXAM_OPENAI_SPARE_MAX_CALLS: "0" \}/.test(src) && /\.\.\.spareEnv, LLM_CASSETTE_ENV_FP/.test(src), "前を作る子の env は名簿 \"-\"・回数 0");
  assert.ok(!/spareChildLeft\s*[=!]/.test(src), "子に回数を分ける形は残っていない");
  const after = src.slice(gate, prep);
  assert.ok(/sp\.assignSpareProblems\(/.test(after) && /process\.env\[SPARE_PROBLEMS_ENV\] = spareProblemsEnvValue\(asg\.ids\)/.test(after), "関所の回数をこの回の名簿に");
  assert.ok(/materialNetHits\(ps, \{ history: readNetStops/.test(after), "網に当たる問題は積む前の関所と同じ数え（materialNetHits）");
  const cur = src.indexOf("process.env.BRAIN_JUDGE_EXAMPLES_EXCLUDE_CONV = p.conv;"), at = src.indexOf("process.env[SPARE_NOW_ENV] = spareNowValue(p.id, rep)"), tryAt = src.indexOf("let fx: HeldFixture | null = null;");
  assert.ok(cur > 0 && at > cur && tryAt > at, "回の印は回の頭（写し・ブレイン・判定の try の前）に置く");
  assert.ok(/else delete process\.env\[SPARE_NOW_ENV\]/.test(src.slice(at - 200, at + 200)), "名簿の外の回は印を消す（前の回の印を持ち越さない）");
  assert.ok(/delete process\.env\[SPARE_NOW_ENV\];\n  \};\n  if \(!LANES\.length\) \{/.test(src), "最後の回の後に印を消す（回の外の呼び出しを名簿の回に数えない）");
});
t("本物の外れの表の作り: 名簿は main の組の頭で1回（関所は main の枝だけ）・全部 on の組は main の控えの名簿・子の env・比べに名簿の食い違いと数", () => {
  const src = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
  const fn = src.indexOf("async function spareAssignFor("), runG = src.indexOf("async function runGroup(");
  assert.ok(fn > 0 && runG > fn, "名簿の決めは1つの関数");
  const body = src.slice(fn, runG);
  const onBranch = body.indexOf("if (o.group === \"on\") {"), gateAt = body.indexOf("runExamSpareGate(");
  assert.ok(onBranch > 0 && gateAt > onBranch, "全部 on の組は関所を通さない（main の控えの名簿を返して先に終わる）");
  assert.ok(/const m = o\.mainNote\.spare;/.test(body), "全部 on の組は main の控えの名簿");
  assert.ok(/groups: 2 \}\)/.test(body), "名簿の見込みは2組分");
  assert.ok(/materialNetHits\(np\.probs, \{ history: readNetStops/.test(body), "網に当たる問題は積む前の関所と同じ数え");
  const call = src.indexOf("const spare = await spareAssignFor("), env = src.indexOf("childEnv[SPARE_PROBLEMS_ENV] = spareProblemsEnvValue(spare.ids)"), note = src.indexOf("const note: RunNote = {"), loop = src.indexOf("for (const p of o.parts) {");
  assert.ok(call > runG && env > call && note > env && loop > note, "名簿を決めてから子の env・控え・回の順");
  assert.ok(/\.\.\.\(spare \? \{ spare \} : \{\}\) \};/.test(src), "控えに名簿を書く（全部 on の組が読む）");
  const cmp = readFileSync(join(__dirname, "..", "realmiss-compare.ts"), "utf8");
  assert.ok(/OpenAI の余りの名簿が main/.test(cmp), "比べの前の点検に名簿の食い違い");
});
console.log(`exam-openai-spare ok ${ok}`);
