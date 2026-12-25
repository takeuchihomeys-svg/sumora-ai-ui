// app/lib/__tests__/brain-shadow-reach-fix.test.ts — 影の比べの対象が一度も回らない穴の直し（2026-12-24 作業員W1・統括役の頼み・どれも既定 off）
//   ③ SHADOW_MARKS_FROM_OFF（本番の off の印も当てる）・② SHADOW_STARVED_SLOT（直近7日で一番回っていない当たりを1つ足す）・④ SHADOW_STAGE_ON_NOW（stageOnNow にも影の上書き）
//   実行: npx tsx app/lib/__tests__/brain-shadow-reach-fix.test.ts
import assert from "node:assert/strict";
import { shadowMatchMarks, shadowRowMarksOf, pickStarvedExtra, pickShadowTargetByMarks, pickShadowTargetsByMarks, shadowCandidates, SHADOW_OFF_PREFIX, type ShadowTarget } from "../brain-shadow";
import { runWithSwitchStage, brainShadowOverrideOf, type SwitchStageCtx, type BrainShadowCtx } from "../switch-stage";
import { stageOnNow } from "../rollout";

let pass = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { pass++; console.log(`  OK  ${name}`); });
const tg = (switch_name: string, priority: number, target_mark: string | null): ShadowTarget => ({ switch_name, stage: "on", priority, max_per_day: 10, target_mark } as ShadowTarget);

(async () => {
  await t("③ 本番の off の印を下見の後ろに足す（0 は足さない・重ねない・無ければ下見のまま）", () => {
    const pre = ["core_cond", "time_map"];
    assert.deepEqual(shadowMatchMarks(pre, { material_marks: { date_wish_s3_fired: 1, time_map: 3, zero_mark: 0 } }), ["core_cond", "time_map", "date_wish_s3_fired"]);
    assert.deepEqual(shadowMatchMarks(pre, null), pre);
    assert.deepEqual(shadowMatchMarks(pre, { material_marks: undefined }), pre);
    assert.deepEqual(shadowMatchMarks([], { material_marks: { b: 1, a: 2 } }), ["a", "b"], "足す印は並べる");
    // on_marks の形: off からだけ当たった印は off:<印>
    assert.deepEqual(shadowRowMarksOf(pre, shadowMatchMarks(pre, { material_marks: { date_wish_s3_fired: 1, time_map: 1 } })), ["core_cond", "time_map", `${SHADOW_OFF_PREFIX}date_wish_s3_fired`]);
    assert.deepEqual(shadowRowMarksOf(pre, pre), pre, "足さない時は下見のまま");
  });
  await t("③ LLM の後に付く印の対象（DATE_WISH_S3 の形）: 下見だけでは当たらず、off の印を足すと当たる", () => {
    const cands = [tg("BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3", 2, "date_wish_s3_fired"), tg("OTHER_NAMED", 2, "core_cond_x")];
    const pre = ["core_cond"];
    assert.equal(pickShadowTargetByMarks(cands, pre), null);
    assert.equal(pickShadowTargetByMarks(cands, shadowMatchMarks(pre, { material_marks: { date_wish_s3_fired: 1 } }))?.switch_name, "BRAIN_DEMOTE_SIGNAL_DATE_WISH_S3");
  });
  await t("② 足す1つ: 上の並びで選ばれなかった当たりのうち直近7日で一番少ない物（優先3・印の名前の無い対象にも順番が来る）", () => {
    const targets = [tg("P2_A", 2, "m1"), tg("P2_B", 2, "m1"), tg("P2_C", 2, "m1"), tg("P2_D", 2, "m1"), tg("P3_LOOSE_1", 3, null), tg("P3_LOOSE_2", 3, null), tg("P2_NOT_HIT", 2, "m9")];
    const cands = shadowCandidates(targets, new Map(), () => true);
    const marks = ["m1"];
    const picked = pickShadowTargetsByMarks(cands, marks, 3);
    assert.deepEqual(picked.map((x) => x.switch_name), ["P2_A", "P2_B", "P2_C"], "今の並びは優先2の印のある物で埋まる（優先3は来ない）");
    const recent = new Map([["P2_A", 30], ["P2_B", 30], ["P2_C", 30], ["P2_D", 12], ["P3_LOOSE_1", 0], ["P3_LOOSE_2", 0], ["P2_NOT_HIT", 0]]);
    assert.equal(pickStarvedExtra(cands, marks, picked, recent)?.switch_name, "P3_LOOSE_1", "同じ数（0）なら候補の並び");
    assert.equal(pickStarvedExtra(cands, marks, [...picked, tg("P3_LOOSE_1", 3, null)], recent)?.switch_name, "P3_LOOSE_2");
    // 当たっていない対象（印 m9 が無い）は数が0でも選ばない
    assert.notEqual(pickStarvedExtra(cands, marks, picked, recent)?.switch_name, "P2_NOT_HIT");
    // 記録の無い対象は 0 と同じ・数の少ない方
    assert.equal(pickStarvedExtra(cands, marks, picked, new Map([["P2_D", 5], ["P3_LOOSE_1", 9], ["P3_LOOSE_2", 7]]))?.switch_name, "P2_D");
    // 全部選ばれている・当たりが無い時は null
    assert.equal(pickStarvedExtra(cands.slice(0, 3), marks, picked, recent), null);
    assert.equal(pickStarvedExtra(cands, [], [], recent), null, "印が無い番は印の名前の無い対象も当たらない");
  });
  const ctxOf = (overrides: SwitchStageCtx["overrides"], shadow?: BrainShadowCtx): SwitchStageCtx => ({ conversationId: "conv-test-0000", overrides, loadedAt: Date.now(), fellBack: false, ...(shadow ? { shadow } : {}) } as SwitchStageCtx);
  const sh: BrainShadowCtx = { readOnly: true, preflight: true };
  const on = { switch_name: "SHADOW_STAGE_ON_NOW", stage: "all", reason: "test" };
  const ack = { switch_name: "ACK_SOFT_NEXT", stage: "all", reason: "brain-shadow-multi" };
  await t("④ 影の上書きの口: 影の入れ物の中・影の行・スイッチ on の時だけ行を返す", () => {
    assert.equal(brainShadowOverrideOf("ACK_SOFT_NEXT"), null, "入れ物の外（本番の流れの外・試験）");
    assert.equal(runWithSwitchStage(ctxOf([on, ack]), () => brainShadowOverrideOf("ACK_SOFT_NEXT")), null, "影でない入れ物（本番の番）");
    assert.deepEqual(runWithSwitchStage(ctxOf([on, ack], sh), () => brainShadowOverrideOf("ACK_SOFT_NEXT")), ack);
    assert.equal(runWithSwitchStage(ctxOf([ack], sh), () => brainShadowOverrideOf("ACK_SOFT_NEXT")), null, "スイッチ off（既定）");
    assert.equal(runWithSwitchStage(ctxOf([on, { switch_name: "ACK_SOFT_NEXT", stage: "all", reason: "manual" }], sh), () => brainShadowOverrideOf("ACK_SOFT_NEXT")), null, "影が書いた行でない（表の行）は返さない");
    assert.equal(runWithSwitchStage(ctxOf([on, ack], sh), () => brainShadowOverrideOf("OTHER_SW")), null, "影が触っていない名");
  });
  await t("④ stageOnNow: 影の入れ物の中で影が on にした名は on・off にした名は off", async () => {
    assert.equal(await runWithSwitchStage(ctxOf([on, ack], sh), () => stageOnNow("ACK_SOFT_NEXT", "conv-test-0000")), true);
    assert.equal(await runWithSwitchStage(ctxOf([on, { ...ack, stage: "off", reason: "brain-shadow" }], sh), () => stageOnNow("ACK_SOFT_NEXT", "conv-test-0000")), false);
  });
  console.log(`brain-shadow-reach-fix: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
