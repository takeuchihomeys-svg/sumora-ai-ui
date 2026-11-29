// npx tsx scripts/lib/__tests__/exam-writer-match.test.ts
import assert from "node:assert/strict";
import { matchDraft, writerMatchOf, writerMatchTable } from "../exam-writer-match";

assert.equal(writerMatchOf("same"), "as_is");
assert.equal(writerMatchOf("same_meaning"), "same_meaning");
assert.equal(writerMatchOf("partial"), "miss");
assert.equal(writerMatchOf("different"), "miss");
assert.equal(writerMatchOf(null), "na");
const t = "かしこまりました！！\n引き続きお部屋お探しさせて頂きます！！";
assert.equal(matchDraft(t, [t]).match, "as_is", "同じ文はそのまま送れた");
assert.equal(matchDraft(null, [t]).match, "na");
assert.equal(matchDraft(t, []).match, "na");
const tb = writerMatchTable([{ scene: "ack", match: "as_is" }, { scene: "ack", match: "miss" }, { scene: "cost", match: "na" }]);
assert.deepEqual(tb[0], { scene: "ack", n: 2, as_is: 1, same_meaning: 0, miss: 1, na: 0 });
console.log("exam-writer-match ok 10");
