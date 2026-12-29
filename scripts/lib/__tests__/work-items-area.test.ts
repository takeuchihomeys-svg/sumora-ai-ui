// scripts/lib/__tests__/work-items-area.test.ts — 台帳の道具 --add の分野は辞書を通す（DB 0・LLM 0）
// 実行: npx tsx scripts/lib/__tests__/work-items-area.test.ts
// 2026-12-30 統括役（#1886 ② の取りこぼし）: 12/30 07:31 の整理の点検で辞書に無い分野が 1→4。「DB の整理整頓（柱9）」（#2070・#2090）と
//   「試験の仕組み（柱8）」（#2072・#2074）が work-items --add から入った（書く台本は ledgerAreaForWrite を通すのに、この道具だけ通していなかった）。
import assert from "node:assert/strict";
import { addAreaOf } from "../../work-items";

let pass = 0, fail = 0;
const t = (name: string, fn: () => void) => { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } };

// 本番の4行の名前（12/30 07:31 の点検の detail.names）は断る・正式の名前を並べて見せる
t("「DB の整理整頓（柱9）」は断る（正式の名前 DB を見せる）", () => {
  const r = addAreaOf("DB の整理整頓（柱9）", "段の表とコードの既定の2つの正本", false);
  assert.equal(r.area, null);
  assert.ok(r.refuse && r.refuse.includes("辞書") && r.refuse.includes("DB") && r.refuse.includes("--area-new"));
});
t("「試験の仕組み（柱8）」は断る（正式の名前 試験 を見せる）", () => {
  const r = addAreaOf("試験の仕組み（柱8）", "試験の env の指紋", false);
  assert.equal(r.area, null);
  assert.ok(r.refuse && r.refuse.includes("試験"));
});
// 言い換えは正式の名前に直す
t("言い換え「整理」→ DB", () => { const r = addAreaOf("整理", "x", false); assert.equal(r.refuse, null); assert.equal(r.area, "DB"); assert.ok(r.note?.includes("正式の名前「DB」")); });
t("言い換え「exam」→ 試験", () => { const r = addAreaOf("exam", "x", false); assert.equal(r.area, "試験"); });
// 正式の名前はそのまま（注意なし）・前後の空白は辞書の鍵で外れる
t("正式の名前「試験」はそのまま（audit-night-cost の --area=試験）", () => { const r = addAreaOf("試験", "晩の費用の見張り", false); assert.deepEqual(r, { area: "試験", refuse: null, note: null }); });
t("前後の空白は同じ名前", () => { const r = addAreaOf(" 地図 ", "x", false); assert.equal(r.area, "地図"); assert.equal(r.refuse, null); });
// 空と種類の名前は題から推す（書く台本と同じ）
t("空は題の頭から推す（AIX で始まる題 → AIX）", () => { const r = addAreaOf(null, "AIX のボタンの種類を全部数える", false); assert.equal(r.area, "AIX"); assert.ok(r.note?.includes("題から")); });
t("種類の名前「土台」は分野でない＝題から推す（地図 → 地図）", () => { const r = addAreaOf("土台", "地図の枝を DB の正本でそろえる", false); assert.equal(r.area, "地図"); assert.ok(r.note?.includes("種類の名前")); });
t("空で題からも推せない時は null（断らない）", () => { const r = addAreaOf(null, "ほげ", false); assert.equal(r.area, null); assert.equal(r.refuse, null); });
// 辞書に足すつもりの新しい名前は --area-new --note でそのまま入れる（注意を出す）
t("--area-new なら辞書に無い名前もそのまま（注意つき）", () => { const r = addAreaOf("新しい分野", "x", true); assert.equal(r.area, "新しい分野"); assert.equal(r.refuse, null); assert.ok(r.note?.includes("新しい名前")); });
// 悪い入力の自己点検: 辞書に無い名前を断らない形に戻すと、ここで止まる
t("自己点検: 辞書に無い名前を allowNew なしで通さない", () => { for (const n of ["DB の整理整頓（柱9）", "試験の仕組み（柱8）", "柱9", "ほげ分野"]) assert.ok(addAreaOf(n, "x", false).refuse, n); });

console.log(`work-items-area: ${pass} ok / ${fail} NG`);
if (fail) process.exit(1);
