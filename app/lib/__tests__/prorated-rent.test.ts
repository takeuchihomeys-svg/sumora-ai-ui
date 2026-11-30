// 実行: npx tsx app/lib/__tests__/prorated-rent.test.ts（台帳 #882 ③）
import assert from "node:assert/strict";
import { proratedRent, daysInMonth, proratedMonthOf, proratedRentLine, PRORATED_ASK_RE, isProratedAsk, reconcileRentSources } from "../prorated-rent";

assert.equal(daysInMonth(2026, 12), 31); assert.equal(daysInMonth(2026, 11), 30); assert.equal(daysInMonth(2028, 2), 29);
// bb8af82a 11-12「12月分の日割り家賃は￥2870円/1日」（管理費込み 89,000 と見た時）
const dec = proratedRent(89_000, "2026-12-31")!;
assert.equal(dec.perDay, 2_870); assert.equal(dec.days, 1); assert.equal(dec.amount, 2_870);
// 1日入居は日割なし（会社の事実 prorated_rent）
assert.deepEqual(proratedRent(89_000, "2027-01-01"), { perDay: 2_870, days: 0, amount: 0, monthDays: 31 });
// 月の途中
assert.deepEqual(proratedRent(90_000, "2026-11-16"), { perDay: 3_000, days: 15, amount: 45_000, monthDays: 30 });
// 読めない
assert.equal(proratedRent(0, "2026-12-01"), null); assert.equal(proratedRent(80_000, "2026-02-30"), null); assert.equal(proratedRent(80_000, "12/31"), null);
// ═══ 材料の1行（2026-11-30 #882 ③・PRORATED_RENT_LINE）═══
{
  const NOW = "2026-11-12T03:00:00Z";
  // 「12月分」の形は日割の月そのもの（日は無い）
  assert.deepEqual(proratedMonthOf([{ text: "12月分の日割りはいくらですか？", at: NOW }], NOW), { y: 2026, m: 12, d: null, label: "12月分" });
  // 年をまたぐ: 11月に「1月分」は翌年
  assert.equal(proratedMonthOf([{ text: "1月分の日割りって", at: NOW }], NOW)?.y, 2027);
  // 前の発言の入居日（日まで）を使う
  const mi = proratedMonthOf([{ text: "日割りはいくらになりますか", at: NOW }, { text: "12月10日に入居したいです", at: "2026-11-10T00:00:00Z" }], NOW);
  assert.equal(mi?.m, 12); assert.equal(mi?.d, 10);
  // 月が読めなければ null（計算しない）
  assert.equal(proratedMonthOf([{ text: "日割りってありますか", at: NOW }], NOW), null);

  const month = { y: 2026, m: 12, d: null, label: "12月分" };
  const r = proratedRentLine({ name: "テスト駅前", roomNo: "208", rentYen: 83_000, adminYen: 6_000, source: "sent_image", month })!;
  assert.equal(r.perDay, 2_870);
  assert.ok(r.line.includes("1日あたり 2,870円") && r.line.includes("89,000円") && r.line.includes("12月は31日"), r.line);
  const d10 = proratedRentLine({ name: "テスト駅前", roomNo: "208", rentYen: 83_000, adminYen: 6_000, source: "pickup", month: { ...month, d: 10 } })!;
  assert.ok(d10.line.includes("12月10日入居なら 22日分 63,140円"), d10.line);
  const d1 = proratedRentLine({ name: "テスト駅前", roomNo: "208", rentYen: 83_000, adminYen: 6_000, source: "pickup", month: { ...month, d: 1 } })!;
  assert.ok(d1.line.includes("12月1日入居は日割なし"), d1.line);
  // 管理費 0 は計算する・管理費が読めない／家賃が読めない／月が無い時は計算しない
  assert.equal(proratedRentLine({ name: "x", roomNo: "1", rentYen: 62_000, adminYen: 0, source: "pickup", month })?.perDay, 2_000);
  assert.equal(proratedRentLine({ name: "x", roomNo: "1", rentYen: 83_000, adminYen: null, source: "pickup", month }), null);
  assert.equal(proratedRentLine({ name: "x", roomNo: "1", rentYen: null, adminYen: 6_000, source: "pickup", month }), null);
  assert.equal(proratedRentLine({ name: "x", roomNo: "1", rentYen: 83_000, adminYen: 6_000, source: "pickup", month: null }), null);
  assert.ok(PRORATED_ASK_RE.test("日割り家賃") && !PRORATED_ASK_RE.test("初期費用はいくら"));
  // 問いの形の短い通だけ（貼った見積書の「日割家賃」の行には当てない）
  assert.ok(isProratedAsk("12月分の日割りはいくらですか？") && isProratedAsk("日割り家賃ってかかりますか") && isProratedAsk("日割り教えてください"));
  assert.ok(!isProratedAsk("日割りでお願いします") && !isProratedAsk(`お見積り\n賃料 63,000\n日割家賃 15,000\n${"・".repeat(200)}`));
}
// ═══ 出所の決め（統括役の決め 11/30: 見積の記録が一番・食い違いは出さない）═══
{
  const sent = { rentYen: 83_000, adminYen: 6_000, source: "sent_image" as const };
  const pick = { rentYen: 83_000, adminYen: 6_000, source: "pickup" as const };
  // 見積の記録なし → 竹内さんの決めの順（送った画像の読み → ピックアップの資料）
  assert.deepEqual(reconcileRentSources(null, [sent, pick]), { kind: "use", pair: sent, estimateChecked: false });
  assert.deepEqual(reconcileRentSources(null, [pick]), { kind: "use", pair: pick, estimateChecked: false });
  assert.deepEqual(reconcileRentSources(null, []), { kind: "none", why: "no_amount" });
  // 見積の記録が家賃だけ・家賃＋管理費のどちらでも合えば使う
  assert.deepEqual(reconcileRentSources(83_000, [sent]), { kind: "use", pair: sent, estimateChecked: true });
  assert.deepEqual(reconcileRentSources(89_000, [sent]), { kind: "use", pair: sent, estimateChecked: true });
  // 合わない（3d2b1f6a の形: 読みは 74,000・見積は 63,000＋8,000）→ 出さない
  assert.equal(reconcileRentSources(63_000, [{ rentYen: 66_000, adminYen: 8_000, source: "sent_image" }]).kind, "mismatch");
  // 見積の記録だけ（管理費が分からない）→ 出さない
  assert.deepEqual(reconcileRentSources(83_000, []), { kind: "none", why: "estimate_only" });
  assert.ok(proratedRentLine({ name: "x", roomNo: "1", rentYen: 83_000, adminYen: 6_000, source: "sent_image", month: { y: 2026, m: 12, d: null, label: "12月分" }, estimateChecked: true })!.line.includes("見積の記録と合う"));
}
console.log("prorated-rent: PASS");
