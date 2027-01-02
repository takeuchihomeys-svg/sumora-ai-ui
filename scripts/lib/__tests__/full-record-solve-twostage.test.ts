// scripts/lib/__tests__/full-record-solve-twostage.test.ts — 解き直しの物差しに本番の見張りの two_stage_fulfilled（竹内さん 10/07）を入れた数え（台帳 #2247・作り物の札だけ・LLM 0・DB 0）
//   実行: npx tsx scripts/lib/__tests__/full-record-solve-twostage.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SOLVE_TWO_STAGE_FULFILS, solveAgreeOf, solveTwoStageFulfilled, solveTwoStageOn, type SolveBrain, type SolveGold } from "../full-record-solve";

let ok = 0;
const t = (name: string, f: () => void) => { f(); ok++; console.log(`  ✓ ${name}`); };
const gold = (kind: string): SolveGold => ({ route: "aix", kind, aims: [], accept: [`AIX:${kind}`] });
const brain = (...codes: string[]): SolveBrain => ({ codes, label: codes.join("+"), twoChoice: false });

t("約束が果たす AIX（見積→見積書・確認→確認の結果・ピックアップ→物件）: 返信か AIX か・種類とも合い", () => {
  for (const [k, c] of [["estimate_sheet", "2段:estimate"], ["property_check_result", "2段:check"], ["acknowledge_check", "2段:check"], ["property_send", "2段:pickup"], ["property_recommendation", "2段:pickup"]] as const) {
    const a = solveAgreeOf(gold(k), brain(c, "2段"), { twoStage: true });
    assert.equal(a.route, true, `${k}←${c}`); assert.equal(a.kind, true, `${k}←${c}`);
  }
});
t("違う約束（見積の約束・竹内さんは確認の結果）・種類の無い 2段・返信だけは外れのまま", () => {
  assert.equal(solveAgreeOf(gold("property_check_result"), brain("2段:estimate", "2段"), { twoStage: true }).route, false);
  assert.equal(solveAgreeOf(gold("estimate_sheet"), brain("2段"), { twoStage: true }).route, false);
  assert.equal(solveAgreeOf(gold("estimate_sheet"), brain("返信"), { twoStage: true }).route, false);
});
t("ブレインが AIX を選んだ番は今まで通り（違う種類の AIX＋約束は種類の外れ）", () => {
  const a = solveAgreeOf(gold("property_check_result"), brain("AIX:estimate_sheet", "AIX", "2段:check", "2段"), { twoStage: true });
  assert.equal(a.route, true); assert.equal(a.kind, false);
});
t("off（EXAM_SOLVE_TWO_STAGE=off）は今までの数え・既定は本番と同じ数え", () => {
  assert.equal(solveAgreeOf(gold("estimate_sheet"), brain("2段:estimate", "2段"), { twoStage: false }).route, false);
  assert.equal(solveTwoStageOn({}), true); assert.equal(solveTwoStageOn({ EXAM_SOLVE_TWO_STAGE: "off" }), false);
});
t("竹内さんが返信の番は変わらない（約束の正解は 2段 のまま）", () => {
  const g: SolveGold = { route: "reply", kind: "promise", aims: [], accept: ["2段"] };
  assert.equal(solveAgreeOf(g, brain("2段:estimate", "2段"), { twoStage: true }).route, true);
  assert.equal(solveAgreeOf({ ...g, kind: "answer", accept: ["返信"] }, brain("AIX:estimate_sheet", "AIX"), { twoStage: true }).route, false);
});
t("対の字は本番の見張り（app/lib/line-watch-judge の two_stage_fulfilled）と同じ3つ", () => {
  const src = readFileSync(join(__dirname, "..", "..", "..", "app", "lib", "line-watch-judge.ts"), "utf8").replace(/\r\n/g, "\n");
  const i = src.indexOf("const fulfils = (a: string) =>"); assert.ok(i > 0, "本番の fulfils が見つからない");
  const body = src.slice(i, src.indexOf("\n    if (burstPress.some(fulfils))", i));
  assert.ok(body.includes(`dActs.has("pickup_promise") && /^property_(send|recommendation|search)$/.test(a)`));
  assert.ok(body.includes(`dActs.has("check_promise") && (a === "property_check_result" || a === "acknowledge_check")`));
  assert.ok(body.includes(`dActs.has("estimate_promise") && a === "estimate_sheet"`));
  assert.deepEqual(Object.keys(SOLVE_TWO_STAGE_FULFILS).sort(), ["check", "estimate", "pickup"]);
  for (const k of ["property_send", "property_recommendation", "property_search"]) assert.ok(SOLVE_TWO_STAGE_FULFILS.pickup.test(k));
  for (const k of ["property_check_result", "acknowledge_check"]) assert.ok(SOLVE_TWO_STAGE_FULFILS.check.test(k));
  assert.ok(SOLVE_TWO_STAGE_FULFILS.estimate.test("estimate_sheet") && !SOLVE_TWO_STAGE_FULFILS.estimate.test("estimate_sheet_x"));
  assert.equal(solveTwoStageFulfilled(null, ["2段:estimate"]), false);
});
console.log(`\nfull-record-solve-twostage: ok ${ok}`);
