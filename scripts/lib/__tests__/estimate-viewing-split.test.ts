// npx tsx scripts/lib/__tests__/estimate-viewing-split.test.ts
import assert from "node:assert/strict";
import { cueOf, VIEW_INVITE_TEXT_RE, dealAt, afterApply, episodeOutcomes, groupRates, cueTable, boundaryRows, type SplitEvent } from "../estimate-viewing-split";

// 型は強い順に1つ（申込 > 費用 > 内覧 > 関心）
assert.equal(cueOf("ここの初期費用計算してください").cue, "cost");
assert.equal(cueOf("この部屋で進めたいです。費用はいくらですか").cue, "apply");
assert.deepEqual(cueOf("この部屋で進めたいです。費用はいくらですか").hits, ["apply", "cost"]);
assert.equal(cueOf("2件目気になります！").cue, "interest");
assert.equal(cueOf("一度見に行きたいです").cue, "view");
assert.equal(cueOf("ありがとうございます").cue, "other");
// こちらの内覧の誘い（日程の語が近い物だけ）
assert.ok(VIEW_INVITE_TEXT_RE.test("ご内覧のご都合の良いお日にちございましたらお知らせください"));
assert.ok(VIEW_INVITE_TEXT_RE.test("内覧の日程いかがでしょうか"));
assert.ok(!VIEW_INVITE_TEXT_RE.test("内覧も可能です。お気軽にどうぞ"));
// 案件と申込以降
const deals = [{ episode_no: 1, started_at: "2026-09-01T00:00:00Z", applied_at: "2026-09-20T00:00:00Z" }, { episode_no: 2, started_at: "2026-10-01T00:00:00Z", applied_at: null }];
assert.equal(dealAt(deals, Date.parse("2026-09-10T00:00:00Z"))?.episode_no, 1);
assert.equal(dealAt(deals, Date.parse("2026-10-05T00:00:00Z"))?.episode_no, 2);
assert.equal(afterApply(deals[0], Date.parse("2026-09-21T00:00:00Z")), true);
assert.equal(afterApply(deals[0], Date.parse("2026-09-19T00:00:00Z")), false);
// 案件の組・その後・打ち切り
const now = Date.parse("2026-12-10T00:00:00Z");
const ev = (conv: string, at: string, action: "estimate" | "viewing", cue: SplitEvent["cue"] = "interest"): SplitEvent => ({ conv, atMs: Date.parse(at), action, via: "aix", cue, hits: [cue], episode: 1 });
const events = [ev("a", "2026-09-01T00:00:00Z", "estimate", "cost"), ev("a", "2026-09-02T00:00:00Z", "viewing"), ev("b", "2026-09-01T00:00:00Z", "estimate", "cost"), ev("c", "2026-12-05T00:00:00Z", "estimate", "cost")];
const dl: Record<string, { applied_at?: string | null; viewing_held_at?: string | null; result?: string | null; result_certainty?: string | null; won_at?: string | null; ended_at?: string | null }> = {
  a: { applied_at: "2026-09-10T00:00:00Z", viewing_held_at: "2026-09-05T00:00:00Z", result: "won", result_certainty: "confirmed" }, b: { ended_at: "2026-10-01T00:00:00Z" }, c: {},
};
const eps = episodeOutcomes(events, (c) => dl[c] ?? null, now);
assert.deepEqual(eps.map((e) => [e.key, e.group, e.applied, e.won, e.censored]), [["a|1", "viewing", true, true, false], ["b|1", "estimate_only", false, false, false], ["c|1", "estimate_only", false, false, true]]);
assert.deepEqual(groupRates(eps), [{ group: "viewing", n: 1, viewed: 1, applied: 1, won: 1, censored: 0 }, { group: "estimate_only", n: 1, viewed: 0, applied: 0, won: 0, censored: 1 }]);
// 材料の行は 7割・5番以上だけ（aix-boundary の Boundary と同じ形）
const many = [...Array.from({ length: 8 }, (_, i) => ev(`e${i}`, "2026-09-01T00:00:00Z", "estimate", "cost")), ev("v0", "2026-09-01T00:00:00Z", "viewing", "cost"),
  ...Array.from({ length: 3 }, (_, i) => ev(`i${i}`, "2026-09-01T00:00:00Z", "viewing", "interest")), ...Array.from({ length: 3 }, (_, i) => ev(`j${i}`, "2026-09-01T00:00:00Z", "estimate", "interest"))];
const rows = boundaryRows(cueTable(many), 120);
assert.deepEqual(rows.map((r) => [r.id, r.aix, r.vs]), [["estview_cost", "estimate_sheet", "viewing_invite"]]);
assert.deepEqual(Object.keys(rows[0]), ["id", "aix", "vs", "when", "take", "source"]);
assert.match(rows[0].source, /9番中8（89%・120日/);
console.log("estimate-viewing-split ok");
// 関心の葉（L2 の地図に合わせる）
{
  const { interestLeafOf, leafKey, moveInBucket, cueWords } = require("../estimate-viewing-split") as typeof import("../estimate-viewing-split");
  assert.equal(moveInBucket("即入居希望"), "すぐ");
  assert.equal(moveInBucket("来月中"), "1〜2か月");
  assert.equal(moveInBucket("4月"), "3か月以上");
  assert.equal(moveInBucket(""), "空");
  assert.equal(leafKey(interestLeafOf("2件目の初期費用はいくらですか？土日に内見できますか", "今月中")), "物件を指した｜費用あり｜申込なし｜内覧できる｜入居すぐ");
  assert.equal(leafKey(interestLeafOf("良さそうですね！県外なので見に行けないです", "")), "感想だけ｜費用なし｜申込なし｜内覧難しい｜入居空");
  assert.deepEqual(cueWords("この部屋で進めたいです。初期費用はいくら"), ["この部屋で", "進めたい", "初期費用", "いくら"]);
  console.log("estimate-viewing-split leaf ok");
}
// L2 の形（資料の字は費用に数えない）
{
  const { l2LeafOf, l2LeafKey, stripMaterial } = require("../estimate-viewing-split") as typeof import("../estimate-viewing-split");
  const mat = "保証会社 日本セーフティー 初期費用 85,000円 敷金 0ヶ月 礼金 1ヶ月";
  assert.ok(!/初期費用|敷金|保証会社/.test(stripMaterial(mat)));
  const a = l2LeafOf(mat, "");
  assert.equal(a.resend, true); assert.equal(a.cost, false); assert.equal(l2LeafKey(a), "resend|cost:0|apply:0|view:unknown");
  assert.equal(l2LeafKey(l2LeafOf("2件目の初期費用はいくらですか", "")), "chose|cost:1|apply:0|view:unknown");
  assert.equal(l2LeafKey(l2LeafOf("見積もりお願いします", "居住中のため")), "none|cost:1|apply:0|view:vacating");
  assert.equal(l2LeafOf("見積もりお願いします", "").estimate_word, true);
  assert.equal(l2LeafKey(l2LeafOf("AとBどちらがいいですかね", "空室です")), "compare|cost:0|apply:0|view:vacant");
  assert.equal(l2LeafKey(l2LeafOf("良さそうです！県外なので行けないです", "")), "word|cost:0|apply:0|view:far");
  console.log("estimate-viewing-split l2 ok");
}
