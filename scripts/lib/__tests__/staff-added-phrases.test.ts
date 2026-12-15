// npx tsx scripts/lib/__tests__/staff-added-phrases.test.ts — スタッフが足した一言の型（台帳 #815）
import assert from "node:assert/strict";
import { addedPhraseKinds, phraseKindsOf, phraseTable } from "../staff-added-phrases";

// 設計知見 2ac1b4b9 の実例の形（ご査収のお礼を頭に足した）
assert.deepEqual(addedPhraseKinds("かしこまりました！！新着が出次第お送りさせて頂きます！！", "ご査収いただきありがとうございます！！\nかしこまりました！！新着が出次第お送りさせて頂きます！！"), ["satisa"]);
assert.deepEqual(addedPhraseKinds("かしこまりました！！", "かしこまりました！！"), [], "同じ型が下書きにもあれば足したと数えない");
assert.deepEqual(addedPhraseKinds("", "ご査収ありがとうございます"), [], "下書きが無い番は数えない");
assert.ok(phraseKindsOf("田中さん\nお世話になっております！！").includes("name") && phraseKindsOf("田中さん\nお世話になっております！！").includes("greeting"));
assert.ok(phraseKindsOf("本日中にご連絡させて頂きます").includes("deadline"));
const t = phraseTable([
  ...Array.from({ length: 4 }, () => ({ scene: "返信:質問", writer: "takeuchi" as const, draft: "はい", sent: "はい！！何卒よろしくお願い致します" })),
  { scene: "返信:質問", writer: "takeuchi" as const, draft: "はい", sent: "はい" },
  ...Array.from({ length: 5 }, () => ({ scene: "返信:質問", writer: "staff" as const, draft: "はい", sent: "はい" })),
], 5);
const tk = t.find((r) => r.who === "竹内さん" && r.kind === "close")!, all = t.find((r) => r.who === "全員" && r.kind === "close")!;
assert.deepEqual([tk.added, tk.turns, tk.share], [4, 5, 80], "竹内さん本人の番だけで数える");
assert.deepEqual([all.added, all.turns, all.share], [4, 10, 40], "全員は全部の番で数える");
assert.equal(phraseTable([{ scene: "少ない", writer: "staff", draft: "a", sent: "よろしくお願いします" }], 5).length, 0, "番が少ない場面は出さない");
console.log("staff-added-phrases ok 9");

// 2026-12-16 作業員W1（#815）: 書き直しを除いた番で 足した／消した を並べる
import { draftKeptRatio, editedPhraseRates, staffAddedMorningLine } from "../staff-added-phrases";
const base = "かしこまりました！！新着が出次第お送りさせて頂きます！！";
assert.ok(draftKeptRatio(base, "田中さん\n" + base) > 0.9, "頭に一言足しただけは下書きが残る");
assert.ok(draftKeptRatio(base, "承知です。明日の内覧は10時でお願いします") < 0.3, "書き直しは残らない");
assert.equal(draftKeptRatio("", "x"), 0);
const turns2 = [
  ...Array.from({ length: 6 }, () => ({ scene: "返信:質問", writer: "staff" as const, draft: base, sent: base + "\n何卒よろしくお願い致します" })), // 足した
  ...Array.from({ length: 4 }, () => ({ scene: "返信:質問", writer: "takeuchi" as const, draft: base, sent: base })), // 足さない
  ...Array.from({ length: 5 }, () => ({ scene: "返信:質問", writer: "staff" as const, draft: base, sent: "全く別の文に書き直しました。よろしくお願いします" })), // 書き直し＝数えない
  ...Array.from({ length: 9 }, () => ({ scene: "対象外:申込以降", writer: "staff" as const, draft: base, sent: base + "\nよろしくお願いします" })), // 申込以降＝数えない
  ...Array.from({ length: 3 }, () => ({ scene: "返信:質問", writer: "staff" as const, draft: base + "\nよろしくお願いします", sent: base })), // 下書きに有って消した
];
const rr = editedPhraseRates(turns2, { minKept: 0.5, minLack: 8 });
const close = rr.find((r) => r.scene === "返信:質問" && r.kind === "close")!;
assert.deepEqual([close.lack, close.added, close.addPct, close.had, close.removed, close.removePct, close.tkLack, close.tkAdded], [10, 6, 60, 3, 3, 100, 4, 0], "書き直しを除き・消した割合と竹内さん本人を並べる");
assert.ok(!rr.some((r) => r.scene.startsWith("対象外")), "申込以降の場面は数えない");
const line = staffAddedMorningLine(rr, 13, 30);
assert.ok(line.includes("過半数の型 1（書き手に渡す候補）") && line.includes("返信:質問｜締め 60%（6/10・消した 100%・竹内さん 0/4）"), line);
assert.ok(staffAddedMorningLine([], 0, 30).includes("物差しが数字を出していない"), "番が0の時は0と言う（黙らない）");
assert.ok(staffAddedMorningLine([], 5, 30).includes("過半数の型 0（書き手に渡さない）｜上位: なし"));
console.log("staff-added-phrases ok 18");
