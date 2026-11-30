// 2026-11-30 作業員L（穴の集め口）
// 実行: npx tsx scripts/lib/__tests__/gap-intake.test.ts
import assert from "node:assert/strict";
import { gapsFromExamLessons, gapsFromChain, gapsFromSceneTree, gapsFromAixAsReply, existingWorkOf, intakeOf, appendHistory, intakeMorningLine, closeOf } from "../gap-intake";
import { gapKeyOf } from "../gap-types";

const D = "2026-11-30";
// 見つけ口ごとの読み
const ex = gapsFromExamLessons({ drafts: [{ scene: "ack", expected_act: "AIX:a", got_act: "返信", miss_kind: "scene_misread", dedupe_key: "exam:FOO_BAR:q094:x" }] }, D);
assert.deepEqual([ex[0].source, ex[0].cause, ex[0].examIds, ex[0].fixSwitch], ["exam_miss", "misread", ["q094"], "FOO_BAR"]);
assert.equal(gapsFromChain({ added: [{ key: "pickup+急ぎ", move: "reply:promise", n: 5 }] }, D)[0].count, 5);
assert.deepEqual(gapsFromSceneTree({ deadEnds: { unknown: ["分:move_in_later（6）", "interested"] } }, D).map((x) => [x.station, x.count]), [["分:move_in_later", 6], ["interested", 1]]);
const ar = gapsFromAixAsReply([{ conv: "36bb96d9-xx", at: "2026-11-26T04:33:11Z", scene: "返信:条件提示", staff_aix: [{ aix_type: "viewing_invite" }] }], D);
assert.deepEqual([ar[0].cause, ar[0].convs, ar[0].samples], ["aix_turn_as_reply", ["36bb96d9"], [{ conv: "36bb96d9", at: "2026-11-26T04:33:11Z" }]]);
// 重ねない: スイッチ名・題・コミット名
const gap = { ...ex[0], key: gapKeyOf(ex[0]) };
assert.deepEqual(existingWorkOf(gap, [{ id: 9, title: "x", stage: "built_off", switch_name: "FOO_BAR" }], []), { ledgerId: 9, commit: null });
assert.deepEqual(existingWorkOf(gap, [{ id: 9, title: "x", stage: "done", switch_name: "FOO_BAR" }], []), { ledgerId: null, commit: null }, "済んだ行には重ねない");
const ch = { ...gapsFromChain({ added: [{ key: "pickup+急ぎ", move: "reply:promise", n: 5 }] }, D)[0] }; const chG = { ...ch, key: gapKeyOf(ch) };
assert.equal(existingWorkOf(chG, [], ["feat(作業員A): 連鎖の型 pickup+急ぎ→reply:promise を足す"]).commit !== null, true);
// 閉じる: on の日の前後の履歴
const hist = { [gap.key]: [{ day: "2026-11-20", count: 10 }, { day: "2026-11-21", count: 10 }, ...[23, 24, 25, 26, 27, 28, 29].map((d) => ({ day: `2026-11-${d}`, count: 2 }))] };
assert.equal(closeOf({ ...gap }, hist, new Map([["FOO_BAR", "2026-11-22T10:00:00Z"]])), "closed");
assert.equal(closeOf({ ...gap }, hist, new Map()), "wait");
// 1晩: 同じ穴はまとめる・候補は問題の無い穴の実物の番
const r = intakeOf({ parts: [...ex, ...ex, ...ar], ledger: [{ id: 9, title: "x", stage: "on", switch_name: "FOO_BAR" }], commits: [], hist: {}, onAt: new Map() });
assert.deepEqual([r.found, r.stacked, r.examCandidates.length], [2, 1, 1]);
assert.equal(r.gaps.find((x) => x.source === "exam_miss")!.count, 2);
assert.equal(intakeMorningLine(r), "- 穴の集め口（gap-intake）: 見つけた 2・重ねた（台帳か枝に同じ仕事）1・閉じた 0・直っていない 0・試験の問題の候補 1");
const h2 = appendHistory({}, r.gaps, D); assert.equal(Object.values(h2)[0].length, 1);
assert.equal(appendHistory(h2, r.gaps, D)[r.gaps[0].key].length, 1, "同じ日は上書き");
console.log("gap-intake ok 6");
// 2026-11-30 残りの口
import { gapsFromFoundGapRows, gapsFromPromiseLife, gapsFromSceneGrid, gapsFromDutyCoverage } from "../gap-intake";
{
  const fg = gapsFromFoundGapRows([{ id: 5, title: "穴の題", stage: "todo" }, { id: 6, title: "済んだ", stage: "done" }], D);
  assert.deepEqual(fg.map((x) => [x.ledgerId, x.source]), [[5, "found_gap"]]);
  const pl = gapsFromPromiseLife([{ metric: "promise_life:kept_in_time", value: 68.3, n: 126 }, { metric: "promise_life:find_miss", value: 8.2, n: 195 }, { metric: "promise_life:record_fact", value: 96, n: 141 }, { metric: "promise_life:conductor_reach", value: 50, n: 0 }], D);
  assert.deepEqual(pl.map((x) => [x.what, x.count]), [["約束の一生 ⑤期限内に果たしたが線に届かない", 17], ["約束の一生 ①見つけるの外れが線に届かない", 3]], "線に届かない段だけ・n 0 は数えない");
  const sg = gapsFromSceneGrid([{ id: "n.chrono", cells: { ack: 0, cost: 2 }, all: 3 }], D);
  assert.deepEqual(sg.map((x) => [x.foundation, x.scene, x.cause]), [["n.chrono", "ack", "misread"]]);
  const dc = gapsFromDutyCoverage({ noDuty: ["l.x"], unlistedMarks: ["m1"] }, D);
  assert.deepEqual(dc.map((x) => x.what), ["受け持ち表に行が無い土台", "部品の表に無い材料の印 m1"]);
  console.log("gap-intake 残りの口 ok 4");
}
