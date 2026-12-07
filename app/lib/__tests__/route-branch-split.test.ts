// 実行: npx tsx app/lib/__tests__/route-branch-split.test.ts（#752 分かれ道×前の通の種類の記録の1行）
import assert from "node:assert/strict";
import { branchSplitOf, branchSplitLine, branchSplitLineOn, BRANCH_SPLITS } from "../route-branch-split";
import { branchTurns, gapTurnOfRow } from "../../../scripts/audit-branch-wide";

// 分:持ち込み × 前の通が探す約束（実物の型・名前は作り物）
const s = branchSplitOf("brought_property", "かしこまりました！！\nご条件に合ったお部屋ピックアップしてお送りさせて頂きます😊！！");
assert.ok(s); assert.equal(s!.act, "2段:check");
const ln = branchSplitLine(s);
assert.ok(ln.includes("記録・決まりではない") && ln.includes("7番中 6") && ln.includes("86%") && ln.includes("あなたが会話を読んで決める"), ln);
// 前の通が違う・分かれ道が違う・開いていない
assert.equal(branchSplitOf("brought_property", "お送りした物件の募集状況確認させて頂きます！！確認出来次第ご連絡させて頂きます！！"), null);
assert.equal(branchSplitOf("condition_change", "ピックアップしてお送りさせて頂きます"), null);
assert.equal(branchSplitOf(null, "ピックアップしてお送りさせて頂きます"), null);
assert.equal(branchSplitLine(null), "");
// 表は 7割以上の組だけ
assert.ok(BRANCH_SPLITS.every((x) => !!x.owner || (x.share >= 0.7 && x.n >= 5))); // 2026-12-02: 竹内さんの決めの行（owner）は割合で立たない
assert.equal(branchSplitLineOn({}), false); assert.equal(branchSplitLineOn({ BRANCH_SPLIT_LINE: "on" }), true);
// 6/1 以降の照らしの行 → 番の実物
const rows = [{ conv: "abcdefgh123", at: "2026-07-01T00:00:00Z", node: "hearing", branch: "brought_property", act: "返信:promise", rt: "brought_property", sub1: "brought_vacancy", oursKind: "探す約束", sentBefore: { property_send: "2026-06-20T00:00:00Z", estimate_sheet: "2026-06-25T00:00:00Z" } }, { conv: "x", at: "2026-07-02T00:00:00Z", node: "pickup", branch: null, act: "返信" }];
assert.deepEqual(gapTurnOfRow(rows[0]).axes, { ours: "探す約束", cust: "brought_property", substate: "brought_vacancy", prevAix: "estimate_sheet" });
assert.equal(gapTurnOfRow(rows[0]).conv, "abcdefgh");
assert.deepEqual([...branchTurns(rows).keys()], ["brought_property"]);
console.log("route-branch-split: PASS");
