// 2026-11-30 作業員L（穴の形をそろえる・竹内さん 11/30 最優先）
// 実行: npx tsx scripts/lib/__tests__/gap-types.test.ts
import assert from "node:assert/strict";
import { gapKeyOf, mergeGaps, gapCloseVerdictOf, closeByOfSource, type Gap } from "../gap-types";

const base = { foundation: "n.promise", scene: "ack", station: null, cause: "material" as const, what: "期限を過ぎた約束が統括に渡らない", count: 3, convs: ["aaaaaaaa-1", "bbbbbbbb-2"], examIds: ["q101"], firstSeen: "2026-11-28", lastSeen: "2026-11-29" };
// 鍵: 見つけ口は入れない・空白や全角を寄せる
assert.equal(gapKeyOf(base), "n.promise|ack|material|期限を過ぎた約束が統括に渡らない");
assert.equal(gapKeyOf({ ...base, what: "期限を過ぎた約束が 統括に渡らない" }), gapKeyOf(base));
// まとめる: 別の見つけ口の同じ穴は1つ・数を足す・会話は重ねない（5まで）・見た日を広げる・元は分かった方
const out = mergeGaps([
  { ...base, source: "promise_life" },
  { ...base, source: "found_gap", count: 2, convs: ["aaaaaaaa", "cccccccc", "dddddddd", "eeeeeeee", "ffffffff"], examIds: ["q101", "q202"], firstSeen: "2026-11-27", lastSeen: "2026-11-30", ledgerId: 664 },
  { ...base, source: "exam_miss", what: "別の穴", count: 1, cause: "unknown" },
]);
assert.equal(out.length, 2);
const g = out[0] as Gap;
assert.deepEqual([g.count, g.convs.length, g.examIds, g.firstSeen, g.lastSeen, g.ledgerId], [5, 5, ["q101", "q202"], "2026-11-27", "2026-11-30", 664]);
assert.deepEqual(g.convs.slice(0, 2), ["aaaaaaaa", "bbbbbbbb"]);
// 閉じる: 7晩そろうまで待つ・半分以下に減れば閉じる・減らなければ直っていない
assert.equal(gapCloseVerdictOf([10, 10], [4, 4, 4]), "wait");
assert.equal(gapCloseVerdictOf([10, 10], [4, 4, 4, 4, 4, 4, 5]), "closed");
assert.equal(gapCloseVerdictOf([10, 10], [8, 9, 7, 8, 9, 8, 8]), "not_fixed");
assert.equal(gapCloseVerdictOf([], [1, 1, 1, 1, 1, 1, 1]), "wait");
// 統括の穴は率が上がったかで閉じる
assert.equal(closeByOfSource("conductor_miss"), "rate_up"); assert.equal(closeByOfSource("chain_gap"), "count_down");
assert.equal(gapCloseVerdictOf([60, 62], [68, 67, 70, 66, 69, 68, 67], { closeBy: "rate_up" }), "closed");
assert.equal(gapCloseVerdictOf([60, 62], [61, 63, 60, 62, 61, 62, 63], { closeBy: "rate_up" }), "not_fixed");
console.log("gap-types ok 5");
