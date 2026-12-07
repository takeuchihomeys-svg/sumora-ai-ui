// 2026-12-01 夜 作業員D: 頼み事の答え漏れ・約束の抜けの元（数え方・会話が止まった・AIX の番を返信・材料が届いていない・読み違い）と同じ形の束ね
// 実行: npx tsx scripts/lib/__tests__/asks-gap-subdivide.test.ts
import assert from "node:assert/strict";
import { causeOf, responseOf, patternsOf, countingWhyOf, asksGapsForIntake } from "../asks-gap-subdivide";

const L = (topic: string, state: string) => ({ quote: "q", topic, at: "2026-11-01T00:00:00Z", state, reAsked: false }) as never;
const A = (o: Partial<{ ours: Array<{ at: string; text: string; isAix: boolean }>; aix: Array<{ at: string; aix_type: string }>; custAfter: number; customerMovedOn: boolean }>) => ({ ours: [], aix: [], custAfter: 1, customerMovedOn: false, ...o });
assert.equal(causeOf(L("cost", "stale"), A({ aix: [{ at: "x", aix_type: "estimate_sheet" }] })), "数え方");
assert.equal(countingWhyOf(A({ aix: [{ at: "x", aix_type: "estimate_sheet" }] })), "後の AIX");
assert.equal(causeOf(L("cost", "stale"), A({ ours: [{ at: "x", text: "[画像]", isAix: false }] })), "数え方");
assert.equal(causeOf(L("cost", "stale"), A({ custAfter: 0 })), "会話が止まった");
assert.equal(causeOf(L("availability", "lapsed"), A({ ours: [{ at: "x", text: "確認します", isAix: false }] })), "AIX の番を返信");
assert.equal(causeOf(L("other", "lapsed"), A({ ours: [{ at: "x", text: "確認します", isAix: false }] })), "材料が届いていない");
assert.equal(causeOf(L("viewing", "stale"), A({ ours: [{ at: "x", text: "はい", isAix: false }] })), "読み違い");
assert.equal(responseOf(A({ ours: [{ at: "x", text: "はい", isAix: false }], aix: [{ at: "y", aix_type: "viewing_invite" }] })), "返信→後で AIX viewing_invite");
const items = [...Array(3)].map((_, i) => ({ conv: "c" + i, topic: "other" as never, state: "lapsed", cause: "材料が届いていない" as const, response: "返信" })).concat([{ conv: "d", topic: "cost" as never, state: "stale", cause: "読み違い" as never, response: "返信" }]);
const ps = patternsOf(items, 3);
assert.equal(ps.length, 1); assert.deepEqual([ps[0].type, ps[0].n, ps[0].owner], ["otherの約束の抜け", 3, "L（仕組み）"]);
// gap-intake に入れるのは material・aix_turn_as_reply・misread だけ（counting は入れない・12/01 夜 統括役の決め）
assert.deepEqual(asksGapsForIntake([{ cause: "counting" }, { cause: "material" }, { cause: "aix_turn_as_reply" }, { cause: "misread" }, { cause: "unknown" }]).map((g) => g.cause), ["material", "aix_turn_as_reply", "misread"]);
// 種類に合わない後の AIX は数え方にしない（費用の問いの後の物件オススメ）
assert.equal(causeOf(L("cost", "stale"), A({ aix: [{ at: "x", aix_type: "property_recommendation" }], ours: [{ at: "x", text: "はい", isAix: false }] })), "AIX の番を返信");
// AIX の画像（物件の送付）は答えではない＝数え方にしない（12/02 cd0503c7）
assert.equal(causeOf(L("place", "stale"), A({ ours: [{ at: "x", text: "[画像]", isAix: true }] })), "読み違い");
console.log("asks-gap-subdivide: ok");
