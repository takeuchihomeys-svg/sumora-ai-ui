// npx tsx app/lib/__tests__/tier-fit-judge.test.ts — 物件の判定に条件の段の札と点を足す（2026-12-02 作業員C・竹内さんの決め 38・統括役の決め）
import assert from "node:assert/strict";
import { buildConditionTiers } from "../condition-tiers";
import { applyTierFit, fitFactsOfJudgment, tierFitCounts } from "../tier-fit-judge";
import { REASON_POINTS, REASON_JA, type Judgment } from "../property-brain";

// 実例（第一 1DK／第二 1K・洋室5帖以上）
const tiers = buildConditionTiers({ form: { floor_plan: "1dkあれば嬉しいが1k5など、8畳あれば助かる" } })!.tiers;
const base = (plan: string, roomJo: number | null, score = 100): Judgment => ({
  index: 0, rank: 1, name: "テスト", verdict: "pass", score, reasonCodes: ["RENT_OK"], flagCodes: [], reasonsJa: ["家賃は上限内"], confidence: "mid", missing: [],
  adYen: null, profitYen: null, imageChecks: [], facts: { floorPlan: plan, roomJo, areaSqm: 20 } as unknown as Judgment["facts"],
});

// 点の表（統括役の考え方: 第一そのまま・第二少し・合わない大きく・帖数は確認ほんの少し）
assert.equal(REASON_POINTS.TIER_1, 0);
assert.ok(REASON_POINTS.TIER_2 < 0 && REASON_POINTS.TIER_2 > -10, "第二は少し下げる");
assert.ok(REASON_POINTS.TIER_NONE <= -20, "どの段にも合わないは大きく下げる");
assert.ok(REASON_POINTS.JO_UNKNOWN < 0 && REASON_POINTS.JO_UNKNOWN > REASON_POINTS.TIER_2, "帖数は確認はほんの少し");
assert.equal(REASON_JA.JO_UNKNOWN, "帖数は確認");

// 第一の段
{ const j = applyTierFit(base("1DK", null), tiers); assert.deepEqual(j.reasonCodes.filter((c) => c.startsWith("TIER") || c === "JO_UNKNOWN"), ["TIER_1"]); assert.equal(j.score, 100); assert.ok(j.reasonsJa.includes("第一の段に合う")); }
// 第二の段（1K・洋室6帖）
{ const j = applyTierFit(base("1K", 6), tiers); assert.ok(j.reasonCodes.includes("TIER_2")); assert.equal(j.score, 100 + REASON_POINTS.TIER_2); }
// 合わない（1K・洋室4.5帖）
{ const j = applyTierFit(base("1K", 4.5), tiers); assert.ok(j.reasonCodes.includes("TIER_NONE")); assert.equal(j.score, 100 + REASON_POINTS.TIER_NONE); assert.equal(j.verdict, "pass", "判定は変えない"); }
// 帖が読めない 1K＝第二の候補・帖数は確認
{ const j = applyTierFit(base("1K", null), tiers); assert.ok(j.reasonCodes.includes("TIER_2") && j.reasonCodes.includes("JO_UNKNOWN")); assert.equal(j.score, 100 + REASON_POINTS.TIER_2 + REASON_POINTS.JO_UNKNOWN); }
// 第一が第二より上・第二が合わないより上（並び）
{ const s1 = applyTierFit(base("1DK", null), tiers).score, s2 = applyTierFit(base("1K", 6), tiers).score, s3 = applyTierFit(base("1K", 4.5), tiers).score; assert.ok(s1 > s2 && s2 > s3); }
// 帖の数字を理由の文に入れない（決め38③）
{ const j = applyTierFit(base("1K", 6), tiers); assert.ok(!j.reasonsJa.some((r) => /\d+(?:\.\d)?\s*(帖|畳)/.test(r))); }
// 2回当てても札と点が重ならない
{ const j1 = applyTierFit(base("1K", 6), tiers); const j2 = applyTierFit(j1, tiers); assert.equal(j2.score, j1.score); assert.equal(j2.reasonCodes.filter((c) => c === "TIER_2").length, 1); }
// 段が無い時は何もしない
{ const b = base("1K", 6); assert.equal(applyTierFit(b, null), b); assert.equal(applyTierFit(b, []), b); }
// 事実の作り方（帖が無ければ rooms なし）
assert.deepEqual(fitFactsOfJudgment(base("1K", null)), { plan: "1K", sqm: 20, rooms: null });
assert.deepEqual(fitFactsOfJudgment(base("1K", 6)).rooms, [{ name: "洋室", jo: 6 }]);
// 数え
assert.deepEqual(tierFitCounts([applyTierFit(base("1DK", null), tiers), applyTierFit(base("1K", null), tiers)]), { TIER_1: 1, TIER_2: 1, JO_UNKNOWN: 1 });
console.log("tier-fit-judge: ok");
