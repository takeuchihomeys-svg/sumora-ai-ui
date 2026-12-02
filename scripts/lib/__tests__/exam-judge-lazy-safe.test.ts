// 2026-12-02 作業員L 2代目（統括役の決め (d) 案B: 安全な lazy）
// 実行: npx tsx scripts/lib/__tests__/exam-judge-lazy-safe.test.ts
import assert from "node:assert/strict";
import { lazySafeSkip, baseRepTally } from "../exam-brain";

const base = { pathOk: false, needRawPath: false, noJudge: false };
assert.equal(lazySafeSkip({ ...base, base: { n: 3, p: 0 } }), true, "前も全部の回で外れ・今も道が外れ＝飛ばす");
assert.equal(lazySafeSkip({ ...base, base: { n: 3, p: 1 } }), false, "前に1回でも合格＝悪化の説明に要る＝判定する");
assert.equal(lazySafeSkip({ ...base, base: null }), false, "前が無い（前を作る回・前に無い問題）＝判定する");
assert.equal(lazySafeSkip({ ...base, base: { n: 0, p: 0 } }), false);
assert.equal(lazySafeSkip({ ...base, pathOk: true, base: { n: 3, p: 0 } }), false, "道が合った回は判定する");
assert.equal(lazySafeSkip({ ...base, needRawPath: true, base: { n: 3, p: 0 } }), false, "本質の道に判定が要る回");
const t = baseRepTally([{ id: "q1", score: { pass: false } }, { id: "q1", score: { pass: true } }, { id: "q2", score: { pass: false } }, { id: "q2", error: "x", score: { pass: true } }, { id: "q3", score: null }]);
assert.deepEqual([...t], [["q1", { n: 2, p: 1 }], ["q2", { n: 1, p: 0 }]], "失敗の回・点の無い回は数えない");
console.log("exam-judge-lazy-safe ok 7");
