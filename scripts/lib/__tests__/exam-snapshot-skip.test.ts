// 2026-12-02 作業員L 2代目（C の調べ: 育つ材料の写しの「控えなかった（失敗）」の内訳）
// 実行: npx tsx scripts/lib/__tests__/exam-snapshot-skip.test.ts
import assert from "node:assert/strict";
import { snapshotSkipLine } from "../exam-frozen-input";
assert.equal(snapshotSkipLine({ hit: 1, miss: 0, skip: 0 }), "控えなかった 0回の内訳: 鍵が要る読み（控えがまだ無い＝材料が欠ける）0回・読みの失敗 0回");
const l = snapshotSkipLine({ hit: 269, miss: 18, skip: 51, skipKeyed: { match_conductor_focus: 30, conductor_turn_vectors: 15 }, skipHttp: { "500:messages": 6 }, skipKeyedByProblem: { q415: 9, q134: 12, "?": 3 } });
assert.ok(l.includes("鍵が要る読み（控えがまだ無い＝材料が欠ける）45回（match_conductor_focus 30・conductor_turn_vectors 15）"));
assert.ok(l.includes("読みの失敗 6回（500:messages 6）"));
assert.ok(l.endsWith("材料が欠けた問題 q134,q415"), "問題の外（?）は出さない");
console.log("exam-snapshot-skip ok 4");
