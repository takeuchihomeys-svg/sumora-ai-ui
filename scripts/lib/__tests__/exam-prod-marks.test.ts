// npx tsx scripts/lib/__tests__/exam-prod-marks.test.ts
// 2026-12-24 作業員W2（#1587）: 試験の問題 → 本番の番・判断の印・新しい問題の候補の数（純関数）
import assert from "node:assert/strict";
import { matchProblemTurns, decisionAfter, marksList, prodCandidates, outOfScopeScene } from "../exam-prod-marks";

const turns = [
  { id: 10, conversation_id: "c1", customer_last_at: "2026-12-02T07:06:36.458Z", scene_key: "返信:質問", decision_id: "d10" },
  { id: 11, conversation_id: "c1", customer_last_at: "2026-12-02T07:06:37.900Z", scene_key: "AIX:estimate_sheet", decision_id: "d11" },
  { id: 12, conversation_id: "c2", customer_last_at: "2026-12-03T01:00:00Z", scene_key: "AIX:viewing_invite", decision_id: null },
];
const m = matchProblemTurns([
  { id: "q1", conv: "c1", at: "2026-12-02T07:06:36.458+00:00" }, // 2秒以内に2つ＝一番近い番
  { id: "q2", conv: "c1", at: "2026-12-02T07:06:40Z", watch: 12 }, // watch があればそれ
  { id: "q3", conv: "c1", at: "2026-12-02T07:06:45Z" }, // 2秒より離れた＝結ばない
  { id: "q4", conv: "c9", at: "2026-12-02T07:06:36Z" }, // 会話に番が無い
], turns);
assert.deepEqual([...m.entries()].map(([k, v]) => [k, v.turn.id, v.via]), [["q1", 10, "time"], ["q2", 12, "watch"]]);

const ds = [{ id: "a", created_at: "2026-12-02T07:05:00Z", mtk: "x" }, { id: "b", created_at: "2026-12-02T07:07:20Z", mtk: "route_brief,ack_confirm:2" }, { id: "c", created_at: "2026-12-02T07:30:00Z", mtk: null }];
assert.equal(decisionAfter("2026-12-02T07:06:36Z", ds)?.id, "b", "at の後 10分以内の最初の判断（前の判断 a は使わない）");
assert.equal(decisionAfter("2026-12-02T07:31:00Z", ds), null, "10分以内に無ければ無し");
assert.deepEqual(marksList("route_brief,ack_confirm:2"), ["ack_confirm", "route_brief"], "名:数 は名だけ・並べる");
assert.equal(marksList(null), null, "mtk の無い判断は分からない（[] にしない）");

const c = prodCandidates([
  { id: 1, scene_key: "返信:質問", marks: ["w", "core"] },
  { id: 2, scene_key: "返信:質問", marks: ["w"] },
  { id: 3, scene_key: "対象外:申込以降", marks: ["w"] },
  { id: 4, scene_key: "AIX:estimate_sheet", marks: ["w"] },
  { id: 5, scene_key: "AIX:estimate_sheet", marks: null },
], new Set([2]), new Set(["w"]));
assert.deepEqual(c, { w: { total: 2, byScene: { "返信:質問": 1, "AIX:estimate_sheet": 1 } } }, "問題になった番・申込以降・印の分からない番・手の印でない印は数えない");
assert.ok(outOfScopeScene("対象外:申込以降") && !outOfScopeScene("返信:質問") && !outOfScopeScene(null));
console.log("exam-prod-marks ok 8");
