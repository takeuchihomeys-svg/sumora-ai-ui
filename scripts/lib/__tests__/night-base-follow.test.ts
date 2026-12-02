// 2026-12-02 作業員D: 夜の基準の追い（EXAM_NIGHT_BASE_FOLLOW・既定 off）
// 実行: npx tsx scripts/lib/__tests__/night-base-follow.test.ts
import assert from "node:assert/strict";
import { followNightBase, nightBaseFollowOn, NIGHT_BASE_FOLLOW_PRIORITY } from "../exam-base-pin";

assert.equal(nightBaseFollowOn({}), false);
assert.equal(nightBaseFollowOn({ EXAM_NIGHT_BASE_FOLLOW: "on" }), true);
const job = { priority: 9, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-01 --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4 --only=q017,q032"] };
const f = followNightBase(job, ["q017", "q013", "q076"], [2, 2, 3, 1])!;
assert.deepEqual(f.added, ["q013", "q076"]);
assert.equal(f.priority, NIGHT_BASE_FOLLOW_PRIORITY);
assert.ok(f.cmds[0].includes("--only=q013,q017,q032,q076"));
assert.ok(f.cmds[0].includes("--repeat=3")); // 依頼の一番大きい回数（4 より小さい）にそろえる
// 足す物が無く、もう先に流す時は書かない
assert.equal(followNightBase({ priority: -40, cmds: ["x --repeat=2 --only=q1"] }, ["q1"], [2]), null);
// 足す物が無くても、後ろに並んでいたら先に流す（回数は変えない）
const g = followNightBase({ priority: 9, cmds: ["x --repeat=4 --only=q1"] }, ["q1"], [2])!;
assert.deepEqual([g.added.length, g.priority, g.cmds[0].includes("--repeat=4")], [0, -40, true]);
// --only の無い夜の基準（全問）は触らない
assert.equal(followNightBase({ priority: 9, cmds: ["x --repeat=4"] }, ["q1"], [2]), null);
console.log("night-base-follow: ok");
