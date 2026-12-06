// 実行: npx tsx app/lib/__tests__/prorated-rent.test.ts（台帳 #882 ③）
import assert from "node:assert/strict";
import { proratedRent, daysInMonth, proratedMonthOf, proratedRentLine, PRORATED_ASK_RE, isProratedAsk, reconcileRentSources, proratedMonthFromRegistered, wideProratedTarget } from "../prorated-rent";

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
// ── 2026-12-06 作業員A（PRORATED_TARGET_WIDE）: ② 登録の入居時期・① 直前の送付の1部屋
{
  const now = "2026-12-06T03:00:00Z";
  assert.deepEqual(proratedMonthFromRegistered("12月中旬", now)?.m, 12);
  assert.equal(proratedMonthFromRegistered("12月中旬", now)?.d, null); // 旬は日にしない（日まで言った時だけ）
  assert.equal(proratedMonthFromRegistered("2027年1月", now)?.y, 2027);
  assert.equal(proratedMonthFromRegistered("12/20", now)?.d, 20);
  for (const t of ["即入居", "1ヶ月以内", "来月", "", null]) assert.equal(proratedMonthFromRegistered(t, now), null, String(t));
  const key = (r: { property_name: string | null; room_no: string | null }) => `${r.property_name}|${r.room_no}`;
  const at = (min: number) => new Date(Date.parse(now) - min * 60_000).toISOString();
  // 直前の送付が1部屋（物件確認した＝お客様の持ち込み）→ その部屋
  assert.deepEqual(wideProratedTarget([{ property_name: "A", room_no: "101", channel: "check", created_at: at(60) }, { property_name: "B", room_no: "202", channel: "pickup", created_at: at(3000) }], now, key), { name: "A", roomNo: "101", by: "check" });
  // 直前の束が2部屋 → 決めない
  assert.equal(wideProratedTarget([{ property_name: "A", room_no: "101", channel: "pickup", created_at: at(60) }, { property_name: "B", room_no: "202", channel: "pickup", created_at: at(61) }], now, key), null);
  // 同じ部屋の2枚（束）→ その部屋
  assert.equal(wideProratedTarget([{ property_name: "A", room_no: "101", channel: "estimate", created_at: at(60) }, { property_name: "A", room_no: "101", channel: "estimate", created_at: at(61) }], now, key)?.by, "estimate");
  // 問いより後の送付・14日より前・号室なしは見ない
  assert.equal(wideProratedTarget([{ property_name: "A", room_no: "101", channel: "check", created_at: new Date(Date.parse(now) + 60_000).toISOString() }], now, key), null);
  assert.equal(wideProratedTarget([{ property_name: "A", room_no: "101", channel: "check", created_at: at(15 * 1440) }], now, key), null);
  assert.equal(wideProratedTarget([{ property_name: "A", room_no: "", channel: "check", created_at: at(60) }], now, key), null);
}
console.log("prorated-rent: PASS");
