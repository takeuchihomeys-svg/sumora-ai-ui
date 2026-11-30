// 実行: npx tsx scripts/lib/__tests__/closing-when.test.ts（#658 決めに行く時）
import assert from "node:assert/strict";
import { closingActOf, toClosingTurns, CLOSING_TITLE } from "../closing-when";
import { subdivideGap } from "../gap-subdivide";
import { gapKeyOf, type Gap } from "../gap-types";

// 照らしの act と試験の正解の両方を読む
for (const a of ["aix:application_push", "AIX:viewing_invite", "reply:invite_apply", "reply:invite_viewing"]) assert.equal(closingActOf(a), "決めに行った", a);
for (const a of ["reply:promise", "AIX:property_check_result", "AIX:meeting_place", "返信", null]) assert.equal(closingActOf(a), "決めに行かない", String(a));
assert.ok(!CLOSING_TITLE.includes("返信の場面")); // L の closingByReplySceneOf と見出しを分ける

// 前の通で分けると決めに行く時が決まる（見積の案内の後→決めに行った・物件を送った後→行かない）
const T = (act: string, ours: string, id: string) => ({ conv: id, act, examId: id, axes: { ours } });
const turns = toClosingTurns([
  ...["a1", "a2", "a3", "a4", "a5"].map((id) => T("reply:invite_viewing", "見積の案内", id)),
  T("reply:promise", "見積の案内", "a6"),
  ...["b1", "b2", "b3", "b4", "b5"].map((id) => T("reply:promise", "物件を送った", id)),
]);
assert.equal(turns.filter((t) => t.act === "決めに行った").length, 5);
const g0 = { source: "found_gap" as const, foundation: "n.closing", scene: null, station: "estimate", cause: "unknown" as const, what: "決めに行く時が決まっていない", count: turns.length, convs: [], examIds: [], firstSeen: "", lastSeen: "" };
const p = subdivideGap({ ...g0, key: gapKeyOf(g0) } as Gap, turns, { axes: ["ours"] });
assert.equal(p.axis?.axis, "ours");
assert.deepEqual(p.decidedGroups.filter((g) => g.top === "決めに行った").map((g) => g.value), ["見積の案内"]);
console.log("closing-when: PASS");
