// npx tsx scripts/lib/__tests__/exam-night-openai-eye.test.ts
import assert from "node:assert/strict";
import { nightOpenaiEyeJob } from "../exam-night-openai-eye";

const base = { id: "1", label: "night-base-2026-12-10", env: { LLM_TEST_MODE: "deepseek-all", EXAM_DB_SNAPSHOT_DAY: "2026-12-10" }, runner: "cmd", nightOnly: true, priority: 9, cmds: ["scripts/brain-exam.ts --label=night-base-2026-12-10 --conv=auto --baseline=main --baseline-only --stage=brain --repeat=4 --only=q1,q2"] };
const r = nightOpenaiEyeJob(base, "2026-12-10", ["q2", "q1", "q2"], {});
assert.ok(r.job);
assert.equal(r.job!.label, "night-oa-2026-12-10");
const cmd = (r.job!.cmds as string[])[0];
assert.ok(!cmd.includes("--baseline"), "DeepSeek の夜の基準を上書きしない");
assert.ok(cmd.includes("--only=q1,q2") && cmd.includes("--repeat=1"));
assert.deepEqual(r.job!.env, { LLM_TEST_MODE: "deepseek-all", EXAM_DB_SNAPSHOT_DAY: "2026-12-10", EXAM_BRAIN_PROVIDER: "openai", EXAM_BRAIN_MODEL: "gpt-6.2-sol" });
assert.equal(r.job!.nightOnly, true);
// 2026-12-28 統括役（#1953・d2c52b34）: 上限は夜の基準の上限を引き継がず既定 $3・env で変える・読めない値は既定
assert.equal(nightOpenaiEyeJob({ ...base, capUsd: 12 }, "2026-12-10", ["q1"], {}).job!.capUsd, 3, "夜の基準の $12 を引き継がない");
assert.equal(nightOpenaiEyeJob(base, "2026-12-10", ["q1"], { EXAM_NIGHT_OPENAI_EYE_CAP_USD: "1.5" }).job!.capUsd, 1.5);
for (const v of ["", "abc", "-1", "0"]) assert.equal(nightOpenaiEyeJob(base, "2026-12-10", ["q1"], { EXAM_NIGHT_OPENAI_EYE_CAP_USD: v }).job!.capUsd, 3, v);
assert.equal(nightOpenaiEyeJob(base, "2026-12-10", [], {}).job, null, "全問の夜は積まない");
assert.equal(nightOpenaiEyeJob(base, "2026-12-10", ["q1"], { EXAM_NIGHT_OPENAI_EYE: "off" }).job, null);
assert.equal(nightOpenaiEyeJob(null, "2026-12-10", ["q1"], {}).job, null);
const many = nightOpenaiEyeJob(base, "2026-12-10", Array.from({ length: 40 }, (_, i) => `q${100 + i}`), { EXAM_NIGHT_OPENAI_EYE_MAX: "5", EXAM_NIGHT_OPENAI_EYE_MODEL: "gpt-6.2-astra" });
assert.match((many.job!.cmds as string[])[0], /--only=q100,q101,q102,q103,q104$/);
assert.equal((many.job!.env as Record<string, string>).EXAM_BRAIN_MODEL, "gpt-6.2-astra");
console.log("exam-night-openai-eye ok");
