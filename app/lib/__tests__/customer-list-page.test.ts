// 2026-12-20 W2: お客様一覧の最新順＋さらに見る（customer-list-page.ts）
import assert from "node:assert/strict";
import { parseListPage, convLatestMap, orderIdsByActivity, slicePage, lastActivityMs, LIST_PAGE_DEFAULT } from "../customer-list-page";

let n = 0;
const sp = (q: string) => new URLSearchParams(q);
assert.equal(parseListPage(sp("view=list")), null, "引数なし＝今まで通り（全員）"); n++;
assert.equal(parseListPage(sp("view=list&limit=80")), null, "limit だけ＝今まで通り（先に出す仮の一覧）"); n++;
assert.deepEqual(parseListPage(sp("view=list&offset=0")), { offset: 0, limit: LIST_PAGE_DEFAULT }); n++;
assert.deepEqual(parseListPage(sp("view=list&limit=50&offset=100")), { offset: 100, limit: 50 }); n++;
assert.deepEqual(parseListPage(sp("view=list&limit=9999&offset=-5")), { offset: 0, limit: 200 }, "上限と負の数"); n++;
assert.deepEqual(parseListPage(sp("view=list&limit=abc&offset=x")), { offset: 0, limit: 50 }); n++;

const conv = convLatestMap([
  { property_customer_id: "A", updated_at: "2026-12-01T00:00:00Z" },
  { property_customer_id: "A", updated_at: "2026-12-10T00:00:00Z" },
  { property_customer_id: "P", updated_at: "2026-12-15T00:00:00Z" },
  { property_customer_id: null, updated_at: "2026-12-19T00:00:00Z" },
]);
assert.equal(conv.get("A"), "2026-12-10T00:00:00Z", "一番新しい会話"); n++;
const focus = new Map([["D", "2026-12-19T00:00:00Z"]]);
const rows = [
  { id: "A", updated_at: "2026-11-01T00:00:00Z" },                          // 会話 12/10
  { id: "B", updated_at: "2026-12-12T00:00:00Z" },                          // 行 12/12
  { id: "C", updated_at: "2026-10-01T00:00:00Z", parent_customer_id: "P" }, // 親の会話 12/15
  { id: "D", updated_at: "2026-09-01T00:00:00Z" },                          // 物件検索の印 12/19
  { id: "E", updated_at: null },                                            // 動き無し
  { id: "F", updated_at: "2026-12-12T00:00:00Z" },                          // B と同じ時刻
];
assert.equal(lastActivityMs(rows[2], conv, focus), Date.parse("2026-12-15T00:00:00Z")); n++;
const ids = orderIdsByActivity(rows, conv, focus);
assert.deepEqual(ids, ["D", "C", "B", "F", "A", "E"], "最後に動きのあった順・同じ時刻は id 順"); n++;

const p1 = slicePage(ids, { offset: 0, limit: 4 });
assert.deepEqual(p1, { ids: ["D", "C", "B", "F"], total: 6, has_more: true, next_offset: 4 }); n++;
const p2 = slicePage(ids, { offset: p1.next_offset!, limit: 4 });
assert.deepEqual(p2, { ids: ["A", "E"], total: 6, has_more: false, next_offset: null }, "さらに見るで残り"); n++;
assert.deepEqual(slicePage(ids, { offset: 10, limit: 4 }), { ids: [], total: 6, has_more: false, next_offset: null }); n++;
// 454人 → 50人ずつ 10回で全員（重ならず漏れない）
const many = Array.from({ length: 454 }, (_, i) => ({ id: "x" + String(i).padStart(3, "0"), updated_at: new Date(Date.UTC(2026, 0, 1) + i * 3600_000).toISOString() }));
const all = orderIdsByActivity(many, new Map(), new Map());
const seen: string[] = []; let off: number | null = 0, pages = 0;
while (off !== null) { const p = slicePage(all, { offset: off, limit: 50 }); seen.push(...p.ids); off = p.next_offset; pages++; }
assert.equal(pages, 10); n++;
assert.deepEqual(seen, all, "重ならず漏れない"); n++;
assert.equal(all[0], "x453", "一番新しい人が先"); n++;
console.log(`customer-list-page: ${n} 通り OK`);
