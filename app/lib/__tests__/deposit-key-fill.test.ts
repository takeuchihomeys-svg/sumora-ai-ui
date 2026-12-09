// npx tsx app/lib/__tests__/deposit-key-fill.test.ts
// 2026-12-10 作業員F（統括役の頼み 案1・案2・竹内さんの決め 12/10）。セルと見出しは本番の拡張の回（property_candidate_pools・リアプロ）の実物の形
import assert from "node:assert/strict";
import { cellDkValue, depositKeyFromCells, monthsFromYen, fillDepositKey } from "../deposit-key-fill";
import { enrichCandidate } from "../candidate-facts";
import { propertyImagePrompt, PROPERTY_IMAGE_PROMPT, PROPERTY_IMAGE_BLANK_DK_LINE } from "../property-image-read";

const HEAD = JSON.stringify(["部屋名更新日", "", "問合せ指定", "図面", "状態", "入居可能日内覧可能日", "間取", "賃料管理費・共益費", "敷金礼金", "保証金償却・敷引", "AD", "内見予約", "印刷用PDF", "メール添付", "MYBOX", "機能", "詳細"]);
const cells = (dk: string, hosho = "なし なし") => ["203 10時間前", "", "無", "", "空室", "相談 ------", "1K 23.79㎡", "57,000円 8,000円", dk, hosho, "2ヶ月 [備考有]", "----"];
const on = { DEPOSIT_KEY_FILL: "on" };

// 1. セルの1つの値
assert.deepEqual(cellDkValue("なし"), { months: 0, yen: null });
assert.deepEqual(cellDkValue("----"), { months: 0, yen: null });
assert.deepEqual(cellDkValue("0"), { months: 0, yen: null });
assert.deepEqual(cellDkValue("0円"), { months: 0, yen: null });
assert.deepEqual(cellDkValue("1.5ヶ月"), { months: 1.5, yen: null });
assert.deepEqual(cellDkValue("1ヶ月[備考有]"), { months: 1, yen: null });
assert.deepEqual(cellDkValue("50,000円"), { months: null, yen: 50000 });
assert.equal(cellDkValue("円"), null, "金額の無い「円」は読まない");
assert.equal(cellDkValue("1"), null, "単位の無い 0 以外の数字は読まない");

// 2. 見出しの位置で読む（実物の形）
assert.deepEqual(depositKeyFromCells(HEAD, cells("なし なし")), { deposit: { months: 0, yen: null }, key: { months: 0, yen: null }, hosho: false });
assert.deepEqual(depositKeyFromCells(HEAD, cells("0 1ヶ月")), { deposit: { months: 0, yen: null }, key: { months: 1, yen: null }, hosho: false });
assert.deepEqual(depositKeyFromCells(HEAD, cells("なし 100,000円[備考有]")), { deposit: { months: 0, yen: null }, key: { months: null, yen: 100000 }, hosho: false });
// 保証金がある（関西）→ 敷金を 0 にしない
assert.equal(depositKeyFromCells(HEAD, cells("0 0", "200,000円 200,000円"))!.deposit, null);
assert.equal(depositKeyFromCells(HEAD, cells("0 0", "200,000円 200,000円"))!.hosho, true);
assert.equal(depositKeyFromCells(HEAD, cells("0 0", "なし ----"))!.hosho, false);
assert.equal(depositKeyFromCells(HEAD, cells("0 0", "なし 円"))!.hosho, false);
// 見出しが無い・2つに分けられない時は読まない
assert.equal(depositKeyFromCells(null, cells("なし なし")), null);
assert.equal(depositKeyFromCells(HEAD, cells("なし")), null);

// 3. 円 → 月数
assert.equal(monthsFromYen(0, 57000), 0);
assert.equal(monthsFromYen(57000, 57000), 1);
assert.equal(monthsFromYen(85000, 57000), 1.5);
assert.equal(monthsFromYen(57000, null), null);
assert.equal(monthsFromYen(5000, 57000), null, "0.5 月より小さい（鍵代などの読み違い）は入れない");

// 4. 候補に埋める（off は何もしない・拡張の値は触らない）
{
  const c: Record<string, unknown> = { head: HEAD, cells: cells("なし 1ヶ月"), rent: 57000 };
  assert.deepEqual(fillDepositKey({ ...c }, {}), []);
  const d = { ...c } as Record<string, unknown> & { src?: Record<string, string> };
  assert.deepEqual(fillDepositKey(d, on).sort(), ["deposit_months", "key_money_months"]);
  assert.equal(d.deposit_months, 0); assert.equal(d.key_money_months, 1); assert.equal(d.src!.deposit_months, "cells_head");
  const e = { ...c, deposit_months: 2 } as Record<string, unknown>;
  fillDepositKey(e, on);
  assert.equal(e.deposit_months, 2, "拡張が読めた値は上書きしない");
  const it = { rent: 70000, deposit_months: 0, key_money_yen: 70000 } as Record<string, unknown> & { src?: Record<string, string> };
  fillDepositKey(it, on);
  assert.equal(it.key_money_months, 1); assert.equal(it.src!.key_money_months, "yen_rent");
}

// 5. enrichCandidate を通す（拡張の回の1件の形）
{
  const prev = process.env.DEPOSIT_KEY_FILL;
  try {
    process.env.DEPOSIT_KEY_FILL = "on";
    const r = enrichCandidate({ name: "オズレジデンス今里SOUTH", rent: 57000, head: HEAD, cells: cells("なし なし"), read_mode: "header" });
    assert.equal(r.deposit_months, 0); assert.equal(r.key_money_months, 0);
    delete process.env.DEPOSIT_KEY_FILL;
    const o = enrichCandidate({ name: "オズレジデンス今里SOUTH", rent: 57000, head: HEAD, cells: cells("なし なし"), read_mode: "header" });
    assert.equal(o.deposit_months ?? null, null, "off は今まで通り読めない");
  } finally { if (prev == null) delete process.env.DEPOSIT_KEY_FILL; else process.env.DEPOSIT_KEY_FILL = prev; }
}

// 6. 画像の読みの指示（off は1文字も変わらない・on は1行だけ足す）
{
  const base = propertyImagePrompt({ IMAGE_READ_STATUS_STRICT: "off" });
  assert.equal(base, PROPERTY_IMAGE_PROMPT);
  const p = propertyImagePrompt({ IMAGE_READ_STATUS_STRICT: "off", IMAGE_READ_BLANK_DK_ZERO: "on" });
  assert.ok(p.includes(PROPERTY_IMAGE_BLANK_DK_LINE));
  assert.equal(p.replace(PROPERTY_IMAGE_BLANK_DK_LINE, ""), PROPERTY_IMAGE_PROMPT);
}

console.log("deposit-key-fill: ok");
