// 2026-12-25 作業員W2（台帳 #1680・KB 061d883d）: 試験に回せる OpenAI の余りの関所（純関数）の試験
//   余りの見込み＝枠×0.95−今の使用−区切りの終わりまでの本番と裏の比べの見込み・1晩の上限＝余り÷残りの晩・影の止まる線に届いたら回さない・見張りの1行
// 実行: npx tsx scripts/lib/__tests__/exam-openai-spare.test.ts（LLM も DB も使わない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { planExamProvider, providerAutoModeOf, providerPartnerOfMeta, providerRolesOfMeta, examOpenaiRolesOf, finalBrainFollowModeOf, planFinalClaudeBrain, PROVIDER_CALLS_PER_REP_WRITER, decideExamSpare, nightStartMsOf, spareProblemsOf, examSpareStopAtUsd, examSpareVerdict, spareModeOf, spareOn, realPartUsd, SPARE_PER_CALL_USD_DEFAULT, SPARE_CALLS_PER_PROBLEM, assignSpareProblems, SPARE_CALLS_PER_REP_BRAIN, SPARE_CALLS_PER_REP_DRAFT, type SpareFacts, type SpareRunLine,
  extraNightUsdOf, extraNightCapOf, extraUsedOf, SPARE_EXTRA_NIGHT_USD_DEFAULT, SPARE_EXTRA_ENV, SPARE_EXTRA_KB } from "../exam-openai-spare";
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
// 2026-12-28 統括役（#1953・竹内さんの決め d2c52b34 が 07d4d82a を置き換え）: 既定は 1晩の余りの分 $10・足し $0・今夜の上限は試験の OpenAI の1日の上限 $10 まで。
//   12/26〜27 の形（1晩 $20＋足し $20・1日の上限なし）の数えを試す試験は、この env で前の形にして式を確かめる
const OLD = { EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "20", EXAM_OPENAI_EXTRA_NIGHT_USD: "20", EXAM_OPENAI_NIGHT_CAP_USD: "off" };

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
  const d = decideExamSpare(base, { ...OLD, EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, false); assert.equal(d.apply, true);
  const used = 53.67 + 84.68, burn = (30 - exam7 + 39.4) / 7, days = (base.periodEndMs - NOW) / 86_400_000;
  const spare = 500 * 0.95 - used - burn * days;
  assert.ok(Math.abs(d.spareUsd! - spare) < 1e-6);
  assert.equal(d.nightsLeft, Math.ceil(days));
  // 2026-12-26 W2（KB 07d4d82a）: 今夜の上限＝余り÷残りの晩（baseCapUsd）＋竹内さんの足し（既定 $20・試験の線の内）
  assert.ok(Math.abs(d.baseCapUsd - spare / Math.ceil(days)) < 1e-6);
  assert.equal(d.extraCapUsd, 20); assert.ok(Math.abs(d.nightCapUsd - (d.baseCapUsd + 20)) < 1e-9);
  assert.equal(d.perCallFrom, "exam_p75"); assert.equal(d.perCallUsd, 0.057);
  assert.equal(d.maxCalls, Math.floor(d.nightCapUsd / 0.057));
  assert.match(d.line, /回数 \d+$/);
  // 足しを止めれば（0）余り÷残りの晩だけ（12/26 より前と同じ数）
  const z = decideExamSpare(base, { ...OLD, EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_EXTRA_NIGHT_USD: "0" });
  assert.ok(Math.abs(z.nightCapUsd - spare / Math.ceil(days)) < 1e-6); assert.equal(z.extraCapUsd, 0);
  assert.equal(z.maxCalls, Math.floor(z.nightCapUsd / 0.057));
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
  // 2026-12-26 W2: 本当の形（今の使用の記録には今夜の試験の分も入る＝rpc は全部の env）で今夜の分を増やす。前は記録を据え置いた形で試していた
  const T = d0.nightCapUsd + 0.01;
  const d = decideExamSpare({ ...base, recordedUsd: base.recordedUsd! + T, examTonightUsd: T }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, true); assert.equal(d.why, "今夜の上限を使い切った"); assert.equal(d.maxCalls, 0);
});
t("1晩の上限（EXAM_OPENAI_SPARE_NIGHT_MAX_USD）・1回の $ の既定と指定", () => {
  const Z = { EXAM_OPENAI_EXTRA_NIGHT_USD: "0" }; // 足しを止めて余りの分だけを見る（足しは下の試験）
  const d = decideExamSpare({ ...base, examCalls7d: calls.slice(0, 5) }, { ...Z, EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "5" });
  assert.equal(d.nightCapUsd, 5); assert.equal(d.baseCapUsd, 5); assert.equal(d.perCallFrom, "default"); assert.equal(d.perCallUsd, SPARE_PER_CALL_USD_DEFAULT);
  assert.equal(d.maxCalls, Math.floor(5 / SPARE_PER_CALL_USD_DEFAULT));
  const d2 = decideExamSpare({ ...base, examCalls7d: [] }, { ...Z, EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "5", EXAM_OPENAI_SPARE_PER_CALL_USD: "0.05" });
  assert.equal(d2.perCallUsd, 0.05); assert.equal(d2.maxCalls, 100);
  // 1晩の上限は余りの分だけに掛かる（足しは別に足す）: 前の形の足し $20 で 5＋20（12/28 からの既定は足し $0・下の d2c52b34 の試験）
  const d3 = decideExamSpare({ ...base, examCalls7d: [] }, { ...OLD, EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "5", EXAM_OPENAI_SPARE_PER_CALL_USD: "0.05" });
  assert.equal(d3.baseCapUsd, 5); assert.equal(d3.extraCapUsd, 20); assert.equal(d3.nightCapUsd, 25); assert.equal(d3.maxCalls, 500);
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
// 2026-12-26 作業員W2（#1680 ③・竹内さんの決め KB a92080dd・統括役 12/26 02時）: 試験のブレインと書き手の送り先を関所で決める（planExamProvider）
{
  const g = (o: Partial<{ hold: boolean; why: string | null; nightLeftUsd: number; perCallUsd: number; skipped: boolean }> = {}) => ({ hold: false, why: null, nightLeftUsd: 10, perCallUsd: 0.05, skipped: false, ...o });
  const none = { brain: false, writer: false };
  const P0 = { mode: "on" as const, manual: none, gate: g(), reps: 20, draftReps: 4, partner: "none" as const, skip: null };
  t("送り先の段: 既定は数えるだけ（shadow）・on・off", () => {
    assert.equal(providerAutoModeOf({}), "shadow"); assert.equal(providerAutoModeOf({ EXAM_PROVIDER_AUTO: "on" }), "on"); assert.equal(providerAutoModeOf({ EXAM_PROVIDER_AUTO: " OFF " }), "off");
    assert.deepEqual(examOpenaiRolesOf({ EXAM_BRAIN_PROVIDER: "OpenAI" }), { brain: true, writer: false });
  });
  t("前の結果の meta から送り先を読む（providerProfiles が無い・読めない＝unknown）", () => {
    assert.equal(providerPartnerOfMeta({ providerProfiles: { brain: "brain-gpt@3", writer: null, unknown: [] } }), "openai");
    assert.equal(providerPartnerOfMeta({ providerProfiles: { brain: null, writer: "writer-gpt@2" } }), "openai");
    assert.equal(providerPartnerOfMeta({ providerProfiles: { brain: null, writer: null, unknown: [] } }), "deepseek");
    assert.equal(providerPartnerOfMeta({ envFp: { hash: "x" } }), "unknown"); assert.equal(providerPartnerOfMeta(null), "unknown"); assert.equal(providerPartnerOfMeta("x"), "unknown");
    // OpenAI だったが係の版が分からない（examProfileVersions の unknown）＝どの係か読めない
    assert.equal(providerPartnerOfMeta({ providerProfiles: { brain: null, writer: null, unknown: ["brain_fresh"] } }), "unknown");
    assert.deepEqual(providerRolesOfMeta({ providerProfiles: { brain: "brain-gpt@3", writer: null, unknown: [] } }), { brain: true, writer: false });
    assert.deepEqual(providerRolesOfMeta({ providerProfiles: { brain: null, writer: null } }), { brain: false, writer: false });
    assert.equal(providerRolesOfMeta({ providerProfiles: { brain: "x", unknown: ["reply_generate"] } }), null);
  });
  t("前の組がブレインだけ OpenAI: 替える係もブレインだけ（見込みもブレインの分だけ）", () => {
    const br = { brain: true, writer: false };
    const a = planExamProvider({ ...P0, partner: "openai", partnerRoles: br, gate: g({ nightLeftUsd: 5.01 }) });
    assert.equal(a.action, "to_openai"); assert.deepEqual(a.roles, br);
    assert.ok(Math.abs(a.estUsd - 20 * SPARE_CALLS_PER_REP_BRAIN * 0.05) < 1e-9, `${a.estUsd}`);
    assert.match(a.line, /OpenAI に替える（ブレイン）$/);
    // 係が読めない（空）の時は両方とみる
    assert.deepEqual(planExamProvider({ ...P0, partner: "openai", partnerRoles: { brain: false, writer: false }, gate: g({ nightLeftUsd: 100 }) }).roles, { brain: true, writer: true });
    // 前の無い回は両方
    assert.deepEqual(planExamProvider({ ...P0, gate: g({ nightLeftUsd: 100 }) }).roles, { brain: true, writer: true });
  });
  t("同じ label の続き（結果がある）: 前の送り先のまま（前が DeepSeek なら替えない・前が OpenAI なら収まれば同じ係で・越える／関所が回さないなら止める）", () => {
    const br = { brain: true, writer: false };
    const ds = { brain: false, writer: false };
    const a = planExamProvider({ ...P0, resume: ds, gate: g({ nightLeftUsd: 1000 }) });
    assert.equal(a.action, "keep"); assert.match(a.why, /前は DeepSeek/);
    const b = planExamProvider({ ...P0, resume: br, gate: g({ nightLeftUsd: 5 }) });
    assert.equal(b.action, "to_openai"); assert.deepEqual(b.roles, br);
    const c = planExamProvider({ ...P0, resume: br, gate: g({ nightLeftUsd: 4.99 }) });
    assert.equal(c.action, "hold"); assert.match(c.why, /DeepSeek で続けると混ざる/);
    assert.equal(planExamProvider({ ...P0, resume: br, gate: g({ hold: true, why: "今夜の上限を使い切った", nightLeftUsd: 100 }) }).action, "hold");
    assert.equal(planExamProvider({ ...P0, resume: br, gate: g({ skipped: true, why: "昼", nightLeftUsd: 100 }) }).action, "hold");
    assert.equal(planExamProvider({ ...P0, resume: "unknown", gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
    // 続きは前の組より先に見る（前の組が OpenAI でも、この label が DeepSeek で始まっていれば DeepSeek のまま）
    assert.equal(planExamProvider({ ...P0, resume: ds, partner: "openai", gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
    // 名指しの回: 前と違う送り先なら止める・同じなら今まで通り（今夜の残りで見る）
    const m1 = planExamProvider({ ...P0, manual: { brain: true, writer: true }, resume: br, gate: g({ nightLeftUsd: 1000 }) });
    assert.equal(m1.action, "hold"); assert.match(m1.why, /同じ label の続きを別の送り先で回さない（前 ブレイン・今 ブレイン＋書き手）/);
    assert.equal(planExamProvider({ ...P0, manual: br, resume: br, gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
    assert.equal(planExamProvider({ ...P0, manual: br, resume: ds, gate: g({ nightLeftUsd: 1000 }) }).action, "hold", "DeepSeek で始めた label を名指しの OpenAI で続けない");
    // 最後の確かめは続きでも替えない
    assert.equal(planExamProvider({ ...P0, skip: "最後の確かめ（替えない）", resume: br, gate: g({ nightLeftUsd: 0 }) }).action, "keep");
  });
  t("使い方の表（provider-profile）の版が決まらない係は OpenAI で流さない: 前の無い回は DeepSeek のまま・前と同じでないと壊れる回は止める", () => {
    const noWriter = { brain: true, writer: false };
    const a = planExamProvider({ ...P0, profileOk: noWriter, gate: g({ nightLeftUsd: 1000 }) });
    assert.equal(a.action, "keep"); assert.match(a.why, /使い方の表の版が決まらない係がある（11\/24 の決め・provider-profile）＝DeepSeek のまま/);
    const b = planExamProvider({ ...P0, partner: "openai", profileOk: noWriter, gate: g({ nightLeftUsd: 1000 }) });
    assert.equal(b.action, "hold"); assert.match(b.why, /OpenAI で流せない・DeepSeek で流すと比べが壊れる/);
    // 替える係がブレインだけなら書き手の版が無くてもよい
    const c = planExamProvider({ ...P0, partner: "openai", partnerRoles: { brain: true, writer: false }, profileOk: noWriter, gate: g({ nightLeftUsd: 1000 }) });
    assert.equal(c.action, "to_openai"); assert.deepEqual(c.roles, { brain: true, writer: false });
    assert.equal(planExamProvider({ ...P0, resume: { brain: false, writer: true }, profileOk: noWriter, gate: g({ nightLeftUsd: 1000 }) }).action, "hold", "続きの書き手の版が無い＝止める");
    // 名指しの回は今まで通り（積む前の確かめは exam-conductor）
    assert.equal(planExamProvider({ ...P0, manual: { brain: false, writer: true }, profileOk: noWriter, gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
  });
  t("見込み＝答え×ブレインの係 5回＋下書き×書き手の係 2回 ×1回の $（自動は両方・名指しは名指しの係だけ）", () => {
    const a = planExamProvider(P0);
    assert.ok(Math.abs(a.estUsd - (20 * SPARE_CALLS_PER_REP_BRAIN + 4 * PROVIDER_CALLS_PER_REP_WRITER) * 0.05) < 1e-9, `${a.estUsd}`);
    const m = planExamProvider({ ...P0, manual: { brain: true, writer: false } });
    assert.ok(Math.abs(m.estUsd - 20 * SPARE_CALLS_PER_REP_BRAIN * 0.05) < 1e-9);
    assert.ok(Math.abs(planExamProvider({ ...P0, gate: g({ perCallUsd: 0 }) }).estUsd - (20 * 5 + 4 * 2) * SPARE_PER_CALL_USD_DEFAULT) < 1e-9, "1回の $ が無ければ既定");
    assert.equal(planExamProvider({ ...P0, reps: 3, draftReps: 9 }).estUsd, Math.round((3 * 5 + 3 * 2) * 0.05 * 10000) / 10000, "下書きの数は答えの数を越えない");
  });
  t("前の無い回（off の組）: on の組の分も取っておける時（見込み×2 が今夜の残りの内）だけ OpenAI に替える", () => {
    const est = (20 * 5 + 4 * 2) * 0.05; // 5.4
    const a = planExamProvider({ ...P0, gate: g({ nightLeftUsd: est * 2 }) });
    assert.equal(a.action, "to_openai"); assert.equal(a.apply, true); assert.match(a.line, /OpenAI に替える（ブレイン＋書き手）$/);
    const b = planExamProvider({ ...P0, gate: g({ nightLeftUsd: est * 2 - 0.01 }) });
    assert.equal(b.action, "keep"); assert.equal(b.apply, false); assert.match(b.why, /×2組が 今夜の残り \$10\.79 を越える＝DeepSeek のまま/);
    const s = planExamProvider({ ...P0, mode: "shadow", gate: g({ nightLeftUsd: 100 }) });
    assert.equal(s.action, "to_openai"); assert.equal(s.apply, false, "数えるだけは替えない"); assert.match(s.line, /替えたつもり（ブレイン＋書き手・数えるだけ）$/);
    assert.equal(planExamProvider({ ...P0, gate: g({ hold: true, why: "余りの見込みが無い", nightLeftUsd: 100 }) }).action, "keep", "関所が回さない＝DeepSeek のまま");
    assert.equal(planExamProvider({ ...P0, gate: g({ skipped: true, why: "昼", nightLeftUsd: 100 }) }).action, "keep");
  });
  t("前の組が OpenAI: 収まれば同じ送り先に・収まらない・関所が回さない時は止める（DeepSeek で流すと比べが壊れる）", () => {
    const a = planExamProvider({ ...P0, partner: "openai", gate: g({ nightLeftUsd: 6 }) });
    assert.equal(a.action, "to_openai"); assert.equal(a.apply, true);
    const b = planExamProvider({ ...P0, partner: "openai", gate: g({ nightLeftUsd: 5 }) });
    assert.equal(b.action, "hold"); assert.equal(b.apply, true); assert.match(b.line, /回さない$/);
    const c = planExamProvider({ ...P0, partner: "openai", gate: g({ hold: true, why: "今夜の上限を使い切った" }) });
    assert.equal(c.action, "hold"); assert.match(c.why, /今夜の上限を使い切った/);
    const d = planExamProvider({ ...P0, mode: "shadow", partner: "openai", gate: g({ nightLeftUsd: 5 }) });
    assert.equal(d.action, "hold"); assert.equal(d.apply, false); assert.match(d.line, /止めたつもり（数えるだけ）$/);
  });
  t("前（main）と比べる回・前が DeepSeek・前が読めない回は替えない", () => {
    for (const partner of ["main", "deepseek", "unknown"] as const) {
      const a = planExamProvider({ ...P0, partner, gate: g({ nightLeftUsd: 1000 }) });
      assert.equal(a.action, "keep", partner); assert.equal(a.apply, false);
    }
    assert.match(planExamProvider({ ...P0, partner: "main" }).why, /前（main）と比べる回/);
  });
  t("名指しの OpenAI の回: 今夜の残りの内なら流す・越える／関所が止めると止める・昼（数えない）は上限を見ない", () => {
    const man = { brain: true, writer: true };
    const est = (20 * 5 + 4 * 2) * 0.05;
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: est }) }).action, "keep");
    const over = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: est - 0.01 }) });
    assert.equal(over.action, "hold"); assert.equal(over.apply, true); assert.match(over.why, /DeepSeek に替えると前との比べが壊れる/);
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ hold: true, why: "余りの見込みが無い", nightLeftUsd: 100 }) }).action, "hold");
    const day = planExamProvider({ ...P0, manual: man, gate: g({ skipped: true, why: "昼（JST 9〜22時）は余りを数えない", hold: true }) });
    assert.equal(day.action, "keep"); assert.match(day.why, /上限を見ない/);
    assert.equal(planExamProvider({ ...P0, manual: man, partner: "main", gate: g({ nightLeftUsd: 100 }) }).action, "keep", "名指しは前の組を見ない（今まで通り）");
  });
  t("最後の確かめ・前（main）を作る子・off の段は何もしない", () => {
    assert.equal(planExamProvider({ ...P0, skip: "最後の確かめ（替えない）", gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
    assert.equal(planExamProvider({ ...P0, mode: "off", gate: g({ nightLeftUsd: 1000 }) }).action, "keep");
    assert.equal(planExamProvider({ ...P0, mode: "off", manual: { brain: true, writer: false }, gate: g({ nightLeftUsd: 0 }) }).action, "keep", "off は上限も見ない");
  });
  t("brain-exam の回の頭: 前（main）を作る前に1回・on の時だけ替える・止める・最後の確かめと前を作る子は飛ばす", () => {
    const src = readFileSync(join(__dirname, "..", "..", "brain-exam.ts"), "utf8").split(/\r?\n/);
    const at = (re: RegExp) => src.findIndex((l) => re.test(l));
    const planAt = at(/const plan = sp\.planExamProvider\(\{ mode: pm, manual, gate, reps, draftReps, partner, partnerRoles, resume, profileOk, skip, capUsd: MAX_USD \}\);/);
    // 2026-12-29（#1680 決め A）: 回の上限は回の中の止め（stopAsked）と同じ MAX_USD＝EXAM_MAX_USD（capUsdOf）を渡す
    const maxAt = at(/^const MAX_USD = capUsdOf\(\);$/);
    assert.ok(maxAt > 0 && maxAt < planAt, `回の上限は回の中の止めと同じ値 ${maxAt} ${planAt}`);
    assert.ok(at(/if \(MAX_USD !== null && overBudget\(spentUsdNow\(\), MAX_USD\)\)/) > 0, "回の中の止めも同じ MAX_USD");
    assert.ok(at(/^          capUsd: plan\.capUsd, countUsd: plan\.countUsd \};$/) > planAt, "回の頭の記録に回の上限と数えた額");
    const pvAt = at(/const pv = examProfileVersions\(\{ \.\.\.process\.env, EXAM_BRAIN_PROVIDER: "openai", EXAM_WRITER_PROVIDER: "openai" \}\);/);
    assert.ok(pvAt > 0 && pvAt < planAt, `使い方の表の版を決める前に読む ${pvAt} ${planAt}`);
    const prepAt = at(/^  if \(BASELINE_MAIN && process\.env\.BRAIN_EXAM_BASELINE_CHILD !== "1"\) \{ const go = await prepareMainBaseline\(\);/);
    assert.ok(planAt > 0 && prepAt > planAt, `前を作る前に決める ${planAt} ${prepAt}`);
    assert.ok(at(/if \(plan\.apply && plan\.action === "to_openai"\) \{ if \(plan\.roles\.brain\) process\.env\.EXAM_BRAIN_PROVIDER = "openai"; if \(plan\.roles\.writer\) process\.env\.EXAM_WRITER_PROVIDER = "openai"; \}/) > planAt, "替えるのは apply の時だけ・前と同じ係だけ");
    // 同じ label の続きはその label の meta の送り先（結果の jsonl がある時だけ）・入口（setupLlmTest）より前に替える＝包みが回の頭の env で送り先を読む
    assert.ok(at(/resume = sp\.providerRolesOfMeta\(metaOf\(LABEL\)\) \?\? "unknown"/) > 0 && at(/resume = sp\.providerRolesOfMeta\(metaOf\(LABEL\)\) \?\? "unknown"/) < planAt, "続きの送り先");
    const setupAt = at(/^  h = await setupLlmTest\(`brain-exam-\$\{LABEL\}`/);
    assert.ok(setupAt > planAt, `入口より前に替える ${planAt} ${setupAt}`);
    assert.ok(at(/if \(plan\.apply && plan\.action === "hold"\) \{ refuseRun\(/) > planAt, "止めるのは apply の時だけ");
    assert.ok(at(/const skip = readTestRun\(process\.env\) === "final-claude" \? "最後の確かめ（替えない）" : process\.env\.BRAIN_EXAM_BASELINE_CHILD === "1" \? "前（main）を作る子（替えない）" : null;/) > 0);
    assert.ok(at(/appendFileSync\(join\(dir, "provider-auto\.jsonl"\)/) > planAt, "回の頭の記録");
  });
  // 2026-12-29 作業員W2（#1680・統括役 12/29 11時台の決め A）: 今夜の残りと比べる額＝見込みと回の上限（EXAM_MAX_USD）の小さい方
  //   12/26〜12/28 の名指しの OpenAI の回 42: 見込み÷記録 中央 4.4倍（2.0〜7.8）。12/28 の night-oa は見込み $6.39＞残り $3.44 で止めたつもり（上限 $3.00 は内・数えるだけの段で流れた）
  t("回の上限: 名指しの回は上限が今夜の残りの内なら流す（見込みが越えても）・境目は内・上限が越える／関所の止めは止める", () => {
    const man = { brain: true, writer: true };
    const est = (20 * 5 + 4 * 2) * 0.05; // 5.4
    const a = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 3 }), capUsd: 1.45 });
    assert.equal(a.action, "keep"); assert.equal(a.apply, false);
    assert.ok(Math.abs(a.estUsd - est) < 1e-9, "見込みは今まで通り");
    assert.equal(a.countUsd, 1.45); assert.equal(a.capUsd, 1.45);
    assert.match(a.why, /^名指しの OpenAI の回・見込み \$5\.40（答え 20・うち下書き 4・1回 \$0\.050）→ 回の上限 \$1\.45 で数える（上限は次の問題の前で止める＝1問ぶん越え得る） は 今夜の残り \$3\.00 の内$/);
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 3 }) }).action, "hold", "上限が無ければ今まで通り止める");
    // 12/28 の night-oa の実物の数（25答え・下書き 0・1回 $0.051・残り $3.44・上限 $3.00）: 見込み約 $6.4 は越えるが上限は内
    const oa = planExamProvider({ ...P0, manual: man, reps: 25, draftReps: 0, gate: g({ nightLeftUsd: 3.44, perCallUsd: 0.051 }), capUsd: 3 });
    assert.equal(oa.action, "keep"); assert.ok(oa.estUsd > 3.44, `${oa.estUsd}`);
    assert.equal(planExamProvider({ ...P0, manual: man, reps: 25, draftReps: 0, gate: g({ nightLeftUsd: 3.44, perCallUsd: 0.051 }) }).action, "hold", "上限を見ないと止める（12/28 の行の形）");
    // 12/27 の対の実物: 関所の止め（今夜の上限を使い切った・残り 0）は上限 1.45 でも止める
    assert.equal(planExamProvider({ ...P0, manual: man, reps: 10, draftReps: 6, gate: g({ hold: true, why: "今夜の上限を使い切った", nightLeftUsd: 0, perCallUsd: 0.054 }), capUsd: 1.45 }).action, "hold");
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 1.45 }), capUsd: 1.45 }).action, "keep", "残り＝上限は内");
    const b = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 1.44 }), capUsd: 1.45 });
    assert.equal(b.action, "hold"); assert.equal(b.apply, true); assert.match(b.why, /回の上限 \$1\.45 で数える（上限は次の問題の前で止める＝1問ぶん越え得る） が 今夜の残り \$1\.44 を越える（DeepSeek に替えると前との比べが壊れる）$/);
    const h = planExamProvider({ ...P0, manual: man, gate: g({ hold: true, why: "今夜の上限を使い切った", nightLeftUsd: 100 }), capUsd: 0.5 });
    assert.equal(h.action, "hold", "関所の止めは上限があっても止める"); assert.match(h.why, /関所の止め（今夜の上限を使い切った）/);
    const s = planExamProvider({ ...P0, mode: "shadow", manual: man, gate: g({ nightLeftUsd: 1.44 }), capUsd: 1.45 });
    assert.equal(s.action, "hold"); assert.equal(s.apply, false, "数えるだけは止めない");
  });
  t("回の上限: 無い・0・負・NaN・Infinity は今まで通り見込みで数える（行も同じ）・見込み以上の上限は見込みで数える（行に上限を書かない）", () => {
    const man = { brain: true, writer: true };
    const base = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 3 }) });
    assert.equal(base.action, "hold"); assert.equal(base.capUsd, null); assert.equal(base.countUsd, base.estUsd);
    for (const c of [null, undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const p = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 3 }), capUsd: c });
      assert.equal(p.action, "hold", String(c)); assert.equal(p.capUsd, null, String(c)); assert.equal(p.countUsd, p.estUsd, String(c));
      assert.equal(p.line, base.line, `行も今まで通り ${c}`);
    }
    const big = planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 6 }), capUsd: 20 });
    assert.equal(big.action, "keep"); assert.equal(big.countUsd, big.estUsd); assert.equal(big.capUsd, 20);
    assert.doesNotMatch(big.line, /回の上限/, "上限が見込み以上＝見込みで数える（行に書かない）");
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 5.39 }), capUsd: 20 }).action, "hold", "上限が見込みより大きい時は見込みが越えると止める");
    assert.equal(planExamProvider({ ...P0, manual: man, gate: g({ nightLeftUsd: 5.39 }), capUsd: 5.4 }).action, "hold", "上限＝見込みは見込みで数える");
  });
  t("回の上限: 自動の道（同じ label の続き・前の組が OpenAI・前の無い回の×2）も見込みと上限の小さい方・昼／最後の確かめ／off は今まで通り", () => {
    const br = { brain: true, writer: false };
    const r = planExamProvider({ ...P0, resume: br, gate: g({ nightLeftUsd: 3 }), capUsd: 2 }); // 見込み 5.0（ブレインだけ）は越えるが上限 2 は内
    assert.equal(r.action, "to_openai"); assert.deepEqual(r.roles, br); assert.equal(r.countUsd, 2);
    assert.equal(planExamProvider({ ...P0, resume: br, gate: g({ nightLeftUsd: 3 }) }).action, "hold", "上限が無ければ今まで通り止める");
    assert.equal(planExamProvider({ ...P0, resume: br, gate: g({ nightLeftUsd: 1.99 }), capUsd: 2 }).action, "hold");
    const p = planExamProvider({ ...P0, partner: "openai", gate: g({ nightLeftUsd: 3 }), capUsd: 3 });
    assert.equal(p.action, "to_openai"); assert.equal(p.countUsd, 3);
    assert.equal(planExamProvider({ ...P0, partner: "openai", gate: g({ nightLeftUsd: 2.99 }), capUsd: 3 }).action, "hold");
    const n = planExamProvider({ ...P0, gate: g({ nightLeftUsd: 4 }), capUsd: 2 });
    assert.equal(n.action, "to_openai"); assert.match(n.why, /回の上限 \$2\.00 で数える（上限は次の問題の前で止める＝1問ぶん越え得る）×2組（on の組の分も取っておく）は 今夜の残り \$4\.00 の内$/);
    const n2 = planExamProvider({ ...P0, gate: g({ nightLeftUsd: 3.99 }), capUsd: 2 });
    assert.equal(n2.action, "keep"); assert.match(n2.why, /×2組が 今夜の残り \$3\.99 を越える＝DeepSeek のまま$/);
    assert.equal(planExamProvider({ ...P0, manual: { brain: true, writer: true }, gate: g({ skipped: true, why: "昼", hold: true }), capUsd: 0.1 }).action, "keep", "昼は上限を見ない（今まで通り）");
    assert.equal(planExamProvider({ ...P0, skip: "最後の確かめ（替えない）", gate: g({ nightLeftUsd: 0 }), capUsd: 0.1 }).action, "keep");
    assert.equal(planExamProvider({ ...P0, mode: "off", gate: g({ nightLeftUsd: 0 }), capUsd: 0.1 }).action, "keep");
    // 竹内さんの足しを使うかも数える額で見る
    const g3 = { ...g({ nightLeftUsd: 30 }), extraLeftUsd: 20 };
    assert.match(planExamProvider({ ...P0, manual: { brain: true, writer: true }, gate: g3, reps: 40 }).line, /・足しを使う）/, "見込み $10.40 は余りの分 $10 を越える");
    assert.doesNotMatch(planExamProvider({ ...P0, manual: { brain: true, writer: true }, gate: g3, reps: 40, capUsd: 3 }).line, /足しを使う/, "上限 $3 は余りの分の内");
  });
  t("全部の記録の物差しの作る前の確かめ（full-record-solve-build）: 積む1行と同じ上限で数える", () => {
    const fb = readFileSync(join(__dirname, "..", "..", "full-record-solve-build.ts"), "utf8").replace(/\r\n/g, "\n");
    assert.match(fb, /async function openaiSpareCheck\(sb: SupabaseClient, reps: number, draftReps: number, capUsd: number\)/);
    assert.match(fb, /profileOk: \{ brain: !!pv\.brain, writer: !!pv\.writer \}, skip: null, capUsd,\n  \}\);/);
    const capAt = fb.indexOf("const capUsd = capOverride ?? est.capUsd ?? 0.5;");
    const checkAt = fb.indexOf("const sc = await openaiSpareCheck(sb, items.length, drafts, capUsd);");
    const queueAt = fb.indexOf("solveQueueCmdOf(run, { cwd: fwd(process.cwd()), capUsd, carryEnv"); // 2027-01-01 統括役（#2247）: 足しの env を写す口を足した（上限は同じ capUsd）
    assert.ok(capAt > 0 && checkAt > capAt && queueAt > checkAt, `上限を決めてから確かめ・同じ上限で積む ${capAt} ${checkAt} ${queueAt}`);
  });
}
// 2026-12-26 作業員W2（#1680 ④・統括役 12/26 02時 (c)）: 最後の確かめのブレインを本番にそろえる（planFinalClaudeBrain）
{
  const F0 = { mode: "on" as const, manualStage: "off", autoStage: "off", claudeSpendUsd: null as number | null, lineUsd: 190, spendFrom: null as string | null };
  t("最後の確かめの段: 既定は数えるだけ（shadow）・on・off", () => {
    assert.equal(finalBrainFollowModeOf({}), "shadow"); assert.equal(finalBrainFollowModeOf({ FINAL_CLAUDE_BRAIN_FOLLOW: " ON " }), "on"); assert.equal(finalBrainFollowModeOf({ FINAL_CLAUDE_BRAIN_FOLLOW: "off" }), "off");
  });
  t("本番の段が両方 off＝ブレインは Claude・何もしない（段の字が空・大文字も off）", () => {
    for (const s of ["off", "", " OFF "]) {
      const p = planFinalClaudeBrain({ ...F0, manualStage: s, autoStage: s });
      assert.equal(p.prodOpenai, false); assert.equal(p.path, "none"); assert.equal(p.mark, false); assert.equal(p.warm, false);
      assert.match(p.line, /ブレインは Claude→ そのまま$/);
    }
  });
  t("手の段が off でない＝ブレインは OpenAI: on は印だけ（温めは要らない）・shadow は入れたつもり・pct は OpenAI の道だけを見る", () => {
    const a = planFinalClaudeBrain({ ...F0, manualStage: "all" });
    assert.equal(a.prodOpenai, true); assert.equal(a.path, "manual"); assert.equal(a.mark, true); assert.equal(a.warm, false);
    const s = planFinalClaudeBrain({ ...F0, mode: "shadow", manualStage: "all" });
    assert.equal(s.mark, false); assert.match(s.line, /印を入れたつもり（数えるだけ・録音は前の Claude の答えを返し得る・結果は Claude の回として残る）$/);
    assert.match(planFinalClaudeBrain({ ...F0, manualStage: "pct:10" }).line, /本番はお客様の 10% だけ OpenAI＝この回は OpenAI の道だけを見る/);
    assert.match(planFinalClaudeBrain({ ...F0, manualStage: "yuma" }).line, /本番は YUMA だけ OpenAI/);
    // 手の段は自動の段より先（本番の包みと同じ順: manualOn が off の番だけ自動を見る）
    assert.equal(planFinalClaudeBrain({ ...F0, manualStage: "all", autoStage: "all", claudeSpendUsd: 10 }).path, "manual");
  });
  t("自動の段: 使用額が線以上＝OpenAI（on は温めて印）・線の手前＝Claude・読めない＝分からない（on は温める）", () => {
    const over = planFinalClaudeBrain({ ...F0, autoStage: "all", claudeSpendUsd: 190, spendFrom: "毎時の控え" });
    assert.equal(over.prodOpenai, true); assert.equal(over.path, "auto"); assert.equal(over.mark, true); assert.equal(over.warm, true);
    assert.match(over.line, /Claude の区切り \$190\.00／線 \$190・毎時の控え（線を越えた）＝ブレインは OpenAI/);
    const so = planFinalClaudeBrain({ ...F0, mode: "shadow", autoStage: "all", claudeSpendUsd: 200 });
    assert.equal(so.mark, false); assert.equal(so.warm, false); assert.match(so.line, /温めて印を入れたつもり（数えるだけ・控えが冷えた始めの数回は Claude になり得る）$/);
    const under = planFinalClaudeBrain({ ...F0, autoStage: "pct:50", claudeSpendUsd: 189.99 });
    assert.equal(under.prodOpenai, false); assert.equal(under.mark, false); assert.equal(under.warm, false); assert.match(under.line, /線の手前/);
    const unk = planFinalClaudeBrain({ ...F0, autoStage: "all", claudeSpendUsd: null });
    assert.equal(unk.prodOpenai, null); assert.equal(unk.mark, false); assert.equal(unk.warm, true);
    assert.equal(planFinalClaudeBrain({ ...F0, mode: "shadow", autoStage: "all", claudeSpendUsd: null }).warm, false, "shadow は温めない");
    assert.equal(planFinalClaudeBrain({ ...F0, autoStage: "all", claudeSpendUsd: Number.NaN }).prodOpenai, null);
  });
  t("off の段は見ない", () => {
    const p = planFinalClaudeBrain({ ...F0, mode: "off", manualStage: "all" });
    assert.equal(p.prodOpenai, null); assert.equal(p.mark, false); assert.equal(p.warm, false); assert.match(p.line, /FINAL_CLAUDE_BRAIN_FOLLOW=off$/);
  });
  t("入口の位置と前提: 最後の確かめの時だけ・録音の後・本番の段の読み込みの前／本番の道は testMode だけで分かれる／録音の鍵は EXAM_BRAIN_PROVIDER を見る", () => {
    const rd = (p: string) => readFileSync(join(__dirname, ...p.split("/")), "utf8").split(/\r?\n/);
    const h = rd("../llm-test-harness.ts");
    const at = (src: string[], re: RegExp) => src.findIndex((l) => re.test(l));
    const cas = at(h, /^  cassette\.installLlmCassette\(env\);/), fin = at(h, /^  if \(final\) \{/), plan = at(h, /const p = fsp\.planFinalClaudeBrain\(\{ mode: fmode, \.\.\.f \}\);/), prod = at(h, /useProdStages\(\{ label: `llm-test \$\{name\}`/);
    assert.ok(cas > 0 && fin > cas && plan > fin && prod > plan, `順 ${cas} ${fin} ${plan} ${prod}`);
    const mark = at(h, /if \(p\.mark && !\(env\.EXAM_BRAIN_PROVIDER \?\? ""\)\.trim\(\)\) \{/);
    assert.ok(mark > plan && mark < prod, "印は on の決め（mark）の時だけ・人が書いた EXAM_BRAIN_PROVIDER は上書きしない");
    const alt = rd("../../../app/lib/llm-alt-provider.ts");
    const gate = alt.findIndex((l, k) => /^    if \(!cfg\.testMode\) \{$/.test(l) && /const bp = await import\("\.\/brain-provider-switch"\);/.test(alt.slice(k + 1, k + 4).join("\n")));
    assert.ok(gate > 0, "本番のブレインの段は testMode だけで分かれる＝最後の確かめ（testMode が無い）は本番と同じ表で決まる");
    const cs = rd("../llm-cassette.ts");
    assert.ok(at(cs, /if \(\(env\.EXAM_BRAIN_PROVIDER \?\? ""\)\.trim\(\)\.toLowerCase\(\) === "openai"\) \{/) > 0, "録音の鍵は EXAM_BRAIN_PROVIDER の印でブレインのモデルを足す");
    assert.ok(at(cs, /if \(String\(env\.LLM_TEST_FINAL_CLAUDE \?\? ""\)\.trim\(\)\) return \/claude\/i\.test\(model\);/) > 0, "最後の確かめの再生は Claude の答えだけ＝OpenAI に回る番は印が無いと前の Claude を返し得る（(b) の前提）");
  });
}
// 2026-12-26 作業員W2（竹内さんの決め KB 07d4d82a「２０ドルまいばんつかってよい」・統括役 12/26 23時台「1晩の上限は「余り÷残りの晩」＋足し」
//   「足しは月の枠の歯止め（$450）を越えない内側」「境目（足しちょうど・足しを越える・env が読めない）も入れて」）: 晩ごとの足し
{
  // 2026-12-28 統括役（#1953）: 足しの仕組みは env で入れた時の形として試す（既定は d2c52b34 で足し $0・下の試験）
  const LOW = { ...OLD, EXAM_OPENAI_SPARE_SHADOW_EST: "low" };
  /** 今夜 T を使った後の事実（本当の形: 今の使用の記録にも今夜の分が入る） */
  const spend = (T: number): SpareFacts => ({ ...base, recordedUsd: base.recordedUsd! + T, examTonightUsd: T });
  const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;
  t("足しの env: 無い・空＝$0（12/28 から・d2c52b34）・0＝止める・読めない（数でない・負・無限・単位付き）＝0 で訳", () => {
    assert.equal(SPARE_EXTRA_NIGHT_USD_DEFAULT, 0); assert.equal(SPARE_EXTRA_ENV, "EXAM_OPENAI_EXTRA_NIGHT_USD"); assert.equal(SPARE_EXTRA_KB, "07d4d82a");
    assert.deepEqual(extraNightUsdOf({}), { usd: 0, why: null });
    assert.deepEqual(extraNightUsdOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: "  " }), { usd: 0, why: null });
    assert.deepEqual(extraNightUsdOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: "20" }), { usd: 20, why: null });
    assert.deepEqual(extraNightUsdOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: "0" }), { usd: 0, why: null });
    assert.deepEqual(extraNightUsdOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: " 7.5 " }), { usd: 7.5, why: null });
    for (const v of ["abc", "-1", "Infinity", "NaN", "20ドル"]) {
      const r = extraNightUsdOf({ EXAM_OPENAI_EXTRA_NIGHT_USD: v });
      assert.equal(r.usd, 0, v); assert.match(r.why ?? "", /^EXAM_OPENAI_EXTRA_NIGHT_USD が読めない（/, v);
    }
  });
  t("足しの今夜の分（純）: 線までの残りの内なら全部・足しちょうど・越える分は線で切る・線が分からない／足しが 0 以下＝0", () => {
    assert.equal(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: 30 }), 20, "余りの分＋足しがちょうど線まで");
    assert.equal(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: 100 }), 20);
    assert.ok(near(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: 29.99 }), 19.99), "足しが線を越える分は切る（月の線が先）");
    assert.equal(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: 5 }), 0, "線までの残りが余りの分より小さい＝0（負にしない）");
    assert.equal(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: null }), 0);
    assert.equal(extraNightCapOf({ extraUsd: 20, baseCapUsd: 10, lineRoomUsd: Number.NaN }), 0);
    assert.equal(extraNightCapOf({ extraUsd: 0, baseCapUsd: 10, lineRoomUsd: 100 }), 0);
    assert.equal(extraNightCapOf({ extraUsd: -5, baseCapUsd: 10, lineRoomUsd: 100 }), 0);
    // 使った足し＝今夜の分のうち余りの分を越えた分（足しの今夜の分まで）
    assert.equal(extraUsedOf({ examTonightUsd: 8, baseCapUsd: 10, extraCapUsd: 20 }), 0);
    assert.equal(extraUsedOf({ examTonightUsd: 10, baseCapUsd: 10, extraCapUsd: 20 }), 0);
    assert.ok(near(extraUsedOf({ examTonightUsd: 17.5, baseCapUsd: 10, extraCapUsd: 20 }), 7.5));
    assert.equal(extraUsedOf({ examTonightUsd: 30, baseCapUsd: 10, extraCapUsd: 20 }), 20);
    assert.equal(extraUsedOf({ examTonightUsd: 45, baseCapUsd: 10, extraCapUsd: 20 }), 20, "越えても足しの今夜の分まで");
  });
  t("晩の途中でも余りの分は変わらない（今夜の分を戻して数える）・今夜の分は今夜の残りで1回だけ引く", () => {
    const d0 = decideExamSpare(spend(0), LOW);
    assert.equal(d0.hold, false); assert.equal(d0.extraCapUsd, 20); assert.equal(d0.extraUsedUsd, 0); assert.equal(d0.extraLeftUsd, 20);
    const mid = decideExamSpare(spend(d0.baseCapUsd + 5), LOW);
    assert.ok(near(mid.baseCapUsd, d0.baseCapUsd), `余りの分 ${mid.baseCapUsd} ${d0.baseCapUsd}`);
    assert.ok(near(mid.nightCapUsd, d0.nightCapUsd));
    assert.ok(near(mid.extraUsedUsd, 5) && near(mid.extraLeftUsd, 15) && near(mid.nightLeftUsd, 15), `${mid.extraUsedUsd} ${mid.extraLeftUsd} ${mid.nightLeftUsd}`);
    assert.match(mid.line, /今夜の試験の OpenAI \$\d+\.\d\d（うち足し \$5\.00）/);
    assert.match(mid.line, /今夜の上限 \$\d+\.\d\d〈試験の OpenAI の1日の上限なし（EXAM_OPENAI_NIGHT_CAP_USD=off）〉（晩の初めの余り \$\d+\.\d\d÷残り \d+晩 \$\d+\.\d\d〈1晩 \$20\.00 まで〉＋竹内さんの足し 07d4d82a \$20\.00）/);
    // 悪い形の自己点検: 前の数え（今の余り÷残りの晩）なら晩の途中で余りの分が縮んでいた
    const oldBase = Math.max(0, mid.spareUsd!) / mid.nightsLeft;
    assert.ok(oldBase < mid.baseCapUsd - 0.1, `前の数えは今夜の分を2度引く ${oldBase} ${mid.baseCapUsd}`);
  });
  t("境目 足しちょうど: 今夜の分が 余りの分＋足し にちょうど届いたら回さない・1回分手前なら1回", () => {
    const d0 = decideExamSpare(spend(0), LOW);
    const cap = d0.nightCapUsd;
    const one = decideExamSpare(spend(cap - d0.perCallUsd), LOW);
    assert.equal(one.hold, false); assert.equal(one.maxCalls, 1);
    const exact = decideExamSpare(spend(cap), LOW);
    assert.equal(exact.hold, true); assert.equal(exact.why, "今夜の上限を使い切った"); assert.equal(exact.maxCalls, 0);
    assert.ok(near(exact.extraUsedUsd, 20, 1e-6) && exact.extraLeftUsd < 1e-6);
  });
  t("境目 足しを越える: 上限を越えて使っても使った足しは足しの今夜の分まで・回さない", () => {
    const d0 = decideExamSpare(spend(0), LOW);
    const over = decideExamSpare(spend(d0.nightCapUsd + 3), LOW);
    assert.equal(over.hold, true); assert.equal(over.maxCalls, 0); assert.equal(over.nightLeftUsd, 0);
    assert.ok(near(over.extraUsedUsd, 20) && over.extraLeftUsd === 0);
  });
  t("境目 月の線が先: 足しは 試験の線（openaiStopAtUsdFor(\"exam\")＝$450）−今の使用−本番と裏の比べの見込み−余りの分 で切る", () => {
    const d = decideExamSpare(base, LOW);
    const N = d.nightsLeft, target = (7 + 25) * N / (N - 1); // 線までの残り（余り−$25）−余りの分（余り÷N）＝$7 になる余り
    const n7 = decideExamSpare({ ...base, recordedUsd: 475 - 84.68 - d.forecastUsd! - target }, LOW);
    assert.ok(near(n7.spareUsd!, target, 1e-6), `余り ${n7.spareUsd}`);
    assert.ok(near(n7.extraCapUsd, 7, 1e-6), `足し ${n7.extraCapUsd}`);
    assert.ok(near(n7.usedUsd! + n7.nightCapUsd + n7.forecastUsd!, 450, 1e-6), "今夜の上限まで使っても 今の使用＋見込み は試験の線ちょうど（本番の分を残す）");
    assert.match(n7.line, /竹内さんの足し 07d4d82a \$7\.00〈EXAM_OPENAI_EXTRA_NIGHT_USD \$20\.00・試験の線 \$450\.00 の内で切った〉/);
    // 線までの残りが余りの分より小さい夜は足し 0（余りの分は今まで通り）
    const n0 = decideExamSpare({ ...base, recordedUsd: 475 - 84.68 - d.forecastUsd! - 20 }, LOW);
    assert.equal(n0.hold, false); assert.equal(n0.extraCapUsd, 0); assert.ok(near(n0.nightCapUsd, n0.baseCapUsd));
    // 線に届いた・余りが無い夜は足しがあっても回さない（止める訳が先）
    assert.equal(decideExamSpare({ ...base, recordedUsd: 370 }, LOW).hold, true);
    assert.equal(decideExamSpare(base, {}).why, "余りの見込みが無い");
  });
  t("境目 env が読めない・0: 足しは 0（今夜の上限は余りの分だけ）・行に訳", () => {
    const bad = decideExamSpare(base, { ...LOW, EXAM_OPENAI_EXTRA_NIGHT_USD: "abc" });
    assert.equal(bad.hold, false); assert.equal(bad.extraCapUsd, 0); assert.equal(bad.extraEnvUsd, 0); assert.ok(near(bad.nightCapUsd, bad.baseCapUsd)); assert.match(bad.extraWhy ?? "", /読めない/);
    assert.match(bad.line, /竹内さんの足し 07d4d82a \$0\.00〈EXAM_OPENAI_EXTRA_NIGHT_USD が読めない（abc）＝足しは 0〉/);
    const zero = decideExamSpare(base, { ...LOW, EXAM_OPENAI_EXTRA_NIGHT_USD: "0" });
    assert.equal(zero.extraCapUsd, 0); assert.equal(zero.extraWhy, null); assert.match(zero.line, /〈EXAM_OPENAI_EXTRA_NIGHT_USD=0＝足しを止めた〉/);
    const def = decideExamSpare(base, LOW);
    assert.doesNotMatch(def.line, /〈EXAM_OPENAI_EXTRA_NIGHT_USD/, "既定で線の内なら訳は書かない");
  });
  t("送り先の行: 今夜の残りのうち足しの分を分けて書く・見込みが余りの分を越えて足しに入る時は「足しを使う」・欄の無い関所は今まで通り", () => {
    const g2 = { hold: false, why: null, nightLeftUsd: 30, perCallUsd: 0.05, skipped: false, extraLeftUsd: 20 };
    const P = { mode: "on" as const, manual: { brain: true, writer: true }, gate: g2, reps: 20, draftReps: 4, partner: "none" as const, skip: null };
    const a = planExamProvider(P); // 見込み (20×5＋4×2)×$0.05＝$5.40 は余りの分 $10 の内
    assert.equal(a.action, "keep"); assert.match(a.line, /今夜の残り \$30\.00（うち竹内さんの足し 07d4d82a \$20\.00）/); assert.doesNotMatch(a.line, /足しを使う/);
    const b = planExamProvider({ ...P, reps: 40 }); // (40×5＋4×2)×$0.05＝$10.40 は余りの分を越えて今夜の残りの内
    assert.equal(b.action, "keep"); assert.match(b.line, /（うち竹内さんの足し 07d4d82a \$20\.00・足しを使う）/);
    const c = planExamProvider({ ...P, gate: { ...g2, extraLeftUsd: undefined } });
    assert.match(c.line, /今夜の残り \$30\.00 の内/); assert.doesNotMatch(c.line, /足し/);
    // 足しの欄が今夜の残りより大きくても、残りを越えて書かない
    assert.match(planExamProvider({ ...P, gate: { ...g2, nightLeftUsd: 3, extraLeftUsd: 20 } }).line, /今夜の残り \$3\.00（うち竹内さんの足し 07d4d82a \$3\.00）/);
  });
  t("つなぎ目: 回の頭（brain-exam）と関所（gate.jsonl）は内訳を数えた回だけ書く・費用の行（audit-exam-cost-daily）が読んで分ける・作る前の確かめが足しの残りを渡す", () => {
    const rd = (p: string) => readFileSync(join(__dirname, ...p.split("/")), "utf8").replace(/\r\n/g, "\n");
    const be = rd("../../brain-exam.ts");
    assert.match(be, /extraLeftUsd: d\.extraLeftUsd, \.\.\.\(d\.spareUsd != null \? \{ baseCapUsd: d\.baseCapUsd, extraCapUsd: d\.extraCapUsd \} : \{\}\) \};/);
    assert.match(be, /\.\.\.\(gate\.baseCapUsd != null \? \{ baseCapUsd: Math\.round\(gate\.baseCapUsd \* 100\) \/ 100, extraCapUsd: Math\.round\(\(gate\.extraCapUsd \?\? 0\) \* 100\) \/ 100 \} : \{\}\),\n\s+capUsd: plan\.capUsd, countUsd: plan\.countUsd \};/);
    const rdr = rd("../exam-openai-spare-read.ts");
    assert.match(rdr, /\.\.\.\(d\.spareUsd != null \? \{ baseCapUsd: Math\.round\(d\.baseCapUsd \* 100\) \/ 100, extraCapUsd: Math\.round\(d\.extraCapUsd \* 100\) \/ 100, extraUsedUsd: Math\.round\(d\.extraUsedUsd \* 100\) \/ 100 \} : \{\}\) \};/);
    const au = rd("../../audit-exam-cost-daily.ts");
    assert.match(au, /for \(const name of \["provider-auto\.jsonl", "gate\.jsonl"\]\)/);
    assert.match(au, /const exBy = oaBy \? extraByNightOf\(spareGateRows\(\), oaBy\) : null;/);
    assert.match(au, /openaiExtra: exBy\?\.\[c\.night\] \?\? null/);
    const fb = rd("../../full-record-solve-build.ts");
    assert.match(fb, /skipped: !!f\.skipped, extraLeftUsd: d\.extraLeftUsd \},/);
    assert.match(fb, /今夜の残り \$\$\{d\.nightLeftUsd\.toFixed\(2\)\}\$\{d\.extraLeftUsd > 0 \? `（うち竹内さんの足し 07d4d82a \$\$\{d\.extraLeftUsd\.toFixed\(2\)\}）` : ""\}・1回 \$\$\{d\.perCallUsd/, "行の $ が欠けていない");
  });
}
// 2026-12-28 統括役（#1953・竹内さんの決め d2c52b34「試験のopenai１日１０ドルまで」・正本 exam-budget-canon）
t("d2c52b34 の既定: 1晩の余りの分 $10・足し $0・今夜の上限は試験の OpenAI の1日の上限 $10 まで（足しの欄は出さない）", () => {
  const d = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(d.hold, false); assert.ok(d.spareUsd! / d.nightsLeft > 10, "余り÷残りの晩は $10 を越える形で試す");
  assert.equal(d.baseCapUsd, 10); assert.equal(d.extraCapUsd, 0); assert.equal(d.nightCapUsd, 10); assert.equal(d.extraEnvUsd, 0);
  assert.equal(d.maxCalls, Math.floor(10 / 0.057));
  assert.match(d.line, /今夜の上限 \$10\.00〈試験の OpenAI は1日 \$10\.00 まで・d2c52b34〉（晩の初めの余り \$\d+\.\d\d÷残り \d+晩 \$10\.00〈1晩 \$10\.00 まで〉）/);
  assert.doesNotMatch(d.line, /竹内さんの足し|うち足し/, "足しの env が無い夜は足しの欄を出さない（07d4d82a は退役）");
});
t("d2c52b34 の切り: env で足しや1晩の余りの分を大きく書いても、今夜の上限は1日の上限を越えない・上限は env で変える／off で外す", () => {
  const big = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_EXTRA_NIGHT_USD: "20", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "20" });
  assert.equal(big.baseCapUsd, 10); assert.equal(big.extraCapUsd, 0); assert.equal(big.nightCapUsd, 10);
  assert.match(big.line, /竹内さんの足し 07d4d82a \$0\.00〈EXAM_OPENAI_EXTRA_NIGHT_USD \$20\.00・試験の OpenAI の1日の上限 \$10\.00 の内で切った〉/);
  const six = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_NIGHT_CAP_USD: "6" });
  assert.equal(six.nightCapUsd, 6); assert.match(six.line, /〈試験の OpenAI は1日 \$6\.00 まで・d2c52b34〉/);
  const small = decideExamSpare(base, { EXAM_OPENAI_SPARE_SHADOW_EST: "low", EXAM_OPENAI_SPARE_NIGHT_MAX_USD: "4" });
  assert.equal(small.nightCapUsd, 4, "1晩の余りの分が小さければそちら");
  const off = decideExamSpare(base, { ...OLD, EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.ok(off.nightCapUsd > 30, `off で前の形（${off.nightCapUsd}）`);
  // 今夜すでに $10 使った夜は回さない
  const T = 10;
  const used = decideExamSpare({ ...base, recordedUsd: base.recordedUsd! + T, examTonightUsd: T }, { EXAM_OPENAI_SPARE_SHADOW_EST: "low" });
  assert.equal(used.hold, true); assert.equal(used.why, "今夜の上限を使い切った");
});
console.log(`exam-openai-spare ok ${ok}`);
