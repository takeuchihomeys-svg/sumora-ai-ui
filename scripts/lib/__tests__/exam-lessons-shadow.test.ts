// npx tsx scripts/lib/__tests__/exam-lessons-shadow.test.ts
import assert from "node:assert/strict";
import { routeOf, missKindOf, shadowLessonsOf, lessonBackOf, lessonsFromExamOn } from "../exam-lessons-shadow";
import { lessonRowProblems } from "../conductor-lessons-write";
import { nightZeroCostSteps } from "../exam-night-jobs";

const m = { id: "q094", stage: "brain", line: "q094#1: ブレイン（道は正解でブレインの答えの依頼の答え方が外れた）・道 AIX:property_check_result/availability → AIX:property_check_result・原因の下書き: 要確認" };
assert.deepEqual(routeOf(m), { expected: "AIX:property_check_result/availability", got: "AIX:property_check_result" });
assert.equal(missKindOf("返信", "AIX:property_send", m), "reply_vs_aix");
assert.equal(missKindOf("AIX:a", "AIX:b", m), "scene_misread");
const r = { label: "ess-1122n-b-p2", at: "2026-11-22T13:00:00Z", switches: ["BRAIN_X"], worseSure: [{ id: "q094", why: "合格 前 1/1 → 今 0/1" }, { id: "q999" }], missStages: [m] };
const d = shadowLessonsOf(r, () => "question");
assert.equal(d.length, 1, "missStages の無い悪化は下書きにしない");
assert.equal(d[0].is_current, false, "shadow＝本番のブレインは読まない");
assert.equal(d[0].source, "exam_shadow");
assert.equal(d[0].dedupe_key, "exam:BRAIN_X:q094:AIX:property_check_result/availability>AIX:property_check_result");
assert.match(d[0].lesson, /^questionの番で正解 AIX:property_check_result\/availability を AIX:property_check_result にした（q094・BRAIN_X on・確かな悪化）$/);
assert.deepEqual(lessonRowProblems(d[0] as never), [], "表の決まり（120字・miss_kind・必須の欄）を満たす");
assert.deepEqual(lessonBackOf([r], new Set([d[0].dedupe_key])), { BRAIN_X: { misses: 2, drafted: 1 } });
assert.equal(lessonsFromExamOn({}), false); assert.equal(lessonsFromExamOn({ CONDUCTOR_LESSONS_FROM_EXAM: "on" }), true);
{ const st = nightZeroCostSteps("x.json"); const i = (f: string) => st.findIndex((s) => s.args[0] === f); assert.ok(i("scripts/exam-lessons-shadow.ts") >= 0 && i("scripts/audit-night-results.ts") < i("scripts/exam-lessons-shadow.ts"), "A の audit-night-results（-exam-lessons.json）の後に下書き（11/29 に後ろへ移した並び・土台の表は次の晩に読む）"); }
console.log("exam-lessons-shadow ok 12");
