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
// ── 2027-01-01 作業員W1（#2221 ②）: 事実の違いと根を返す（今までの3つは同じ） ──
{
  const d = "内覧は12月5日の14時でご案内させて頂きます！！", s = "内覧は12月9日の14時でご案内させて頂きます！！";
  const a = matchDraft(d, [s]);
  assert.equal(a.match, "miss");
  assert.deepEqual(a.facts?.conflict, ["datetime"], "事実の違いの種類を返す");
  assert.equal(a.factDiff, true);
  assert.equal(a.factRoots, undefined, "根の材料を渡さない時は根を返さない（今までと同じ）");
  const b = matchDraft(d, [s], { roots: { convWindow: "12月9日の14時で", convAll: null, records: null, writerMats: null } });
  assert.equal(b.match, a.match, "根の材料を渡しても判定は同じ");
  assert.equal(b.factRoots?.length, 1);
  assert.equal(b.factRoots?.[0].kind, "datetime");
  assert.ok(["fabricated", "misread"].includes(String(b.factRoots?.[0].root)), "正しい値が窓にあり下書きの値が無い＝書き手の根");
  assert.ok(b.factRoots?.every((x) => !/[0-9]/.test(x.why)), "根の訳に値を入れない");
  const c = matchDraft(t, [t], { roots: { convWindow: "", convAll: null, records: null, writerMats: null } });
  assert.deepEqual(c.factRoots, [], "事実の違いが無い番は空");
  assert.equal(matchDraft(null, [t], { roots: { convWindow: "", convAll: null, records: null, writerMats: null } }).facts, null);
}
console.log("exam-writer-match ok 21");
