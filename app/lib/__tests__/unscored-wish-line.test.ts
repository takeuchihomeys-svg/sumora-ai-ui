// app/lib/__tests__/unscored-wish-line.test.ts — 点に入らない希望の1行（#790・UNSCORED_WISH_LINE）
import assert from "node:assert/strict";
import { unscoredWishItems, unscoredWishLine, unscoredWishNoteForBundle, unscoredWishLineOn } from "../unscored-wish-line";
import { parseEquipmentWants } from "../listing-equipment";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

t("既定は off", () => assert.equal(unscoredWishLineOn({}), false));
t("env で on", () => assert.equal(unscoredWishLineOn({ UNSCORED_WISH_LINE: "on" }), true));
t("空なら空", () => { assert.equal(unscoredWishLine([]), ""); assert.equal(unscoredWishNoteForBundle([{ equipment: null }, {}]), ""); });
t("喫煙・家具家電は出さない・重なりは1つ", () => {
  assert.deepEqual(unscoredWishItems(["禁煙", "家具付き", "音が通りにくい部屋", "音が通りにくい部屋", { text: "カウンター付きキッチン" }]), ["音が通りにくい部屋", "カウンター付きキッチン"]);
});
t("最大6つ・長い物は切る", () => {
  const xs = unscoredWishItems(["あ1あ", "あ2あ", "あ3あ", "あ4あ", "あ5あ", "あ6あ", "あ7あ", "ああああああああああああああああああああああああああああ"]);
  assert.equal(xs.length, 6);
  assert.ok(unscoredWishItems(["ああああああああああああああああああああああああああああ"])[0].endsWith("…"));
});
t("実物の言い方（条件の欄 → parseEquipmentWants の uncovered → 1行）", () => {
  const w = parseEquipmentWants({ preferences: "音が通りにくい部屋、カウンター付きキッチン、オートロック" } as never);
  const ln = unscoredWishLine(w.uncovered);
  assert.ok(ln.startsWith("【点に入らない希望】"), ln);
  assert.ok(ln.includes("音が通りにくい部屋") && ln.includes("カウンター付きキッチン"), ln);
  assert.ok(!ln.includes("オートロック"), ln); // 鍵に当たる設備は点に入る＝出さない
});
t("AIX の束は行の equipment.uncovered を合わせる", () => {
  const n = unscoredWishNoteForBundle([{ equipment: { uncovered: ["洗面台が広い"] } }, { equipment: { uncovered: ["洗面台が広い", "音が通りにくい部屋"] } }]);
  assert.ok(n.includes("「洗面台が広い」「音が通りにくい部屋」"), n);
  assert.ok(n.includes("合うと書かない"), n);
});
console.log(`unscored-wish-line ok ${ok}`);
