// 実行: npx tsx app/lib/__tests__/contract-terms-all-sent.test.ts（台帳 #882 ⑤・実物 7ec16043）
import assert from "node:assert/strict";
import { isWholeSentReference, pickAllSentTargets, allSentHeader } from "../contract-terms-all-sent";
import { detectContractTermTopics } from "../contract-terms-question";

// 全体を指す（実物と同じ形）
for (const t of ["教えてくださったところに駐車場ってありますか？", "送っていただいた物件に駐車場ありますか", "ご紹介頂いたお部屋で敷金なしのところはありますか？", "どの物件もペット飼えますか？", "送ってもらったのは全部フリーレントついてますか"])
  assert.ok(isWholeSentReference(t), t);
// 1つを指す・全体を指さない
for (const t of ["こちらの物件は駐車場ありますか？", "エステムコート大阪城南は駐車場ありますか", "駐車場ってありますか？", "教えてください", "送ってくださいね"])
  assert.equal(isWholeSentReference(t), false, t);
// 7ec16043 の問いは契約条件の網（駐車場）に当たる
assert.ok(detectContractTermTopics("教えてくださったところに駐車場ってありますか？").includes("parking"));

// 送った物件の並べ方（7ec16043 の実物の送付・番は 11/20）
const sent = [
  { property_name: "ディナスティ清水谷", room_no: "604", created_at: "2026-11-09T01:44:00Z" },
  { property_name: "ディナスティ清水谷", room_no: "604", created_at: "2026-11-09T01:43:00Z" },
  { property_name: "エステムコート大阪城南", room_no: "601", created_at: "2026-11-04T03:00:00Z" },
  { property_name: "ディナスティ清水谷III", room_no: "201", created_at: "2026-11-04T03:00:00Z" },
  { property_name: "ODESSA南船場", room_no: "102", created_at: "2026-11-04T03:00:00Z" },
  { property_name: "タウンコート桜川", room_no: "510", created_at: "2026-11-28T03:00:00Z" }, // 問いより後＝外す
];
const p = pickAllSentTargets(sent, "2026-11-20T10:11:15Z");
assert.deepEqual(p.rows.map((r) => r.property_name), ["ディナスティ清水谷", "エステムコート大阪城南", "ディナスティ清水谷III", "ODESSA南船場"], "同じ物件は1つ・14日より前（11/04）も入る・問いより後は外す");
assert.equal(p.tooMany, false);
// 多すぎる時は新しい順に max まで・tooMany
const many = Array.from({ length: 8 }, (_, k) => ({ property_name: `物件${k}`, room_no: String(100 + k), created_at: `2026-11-1${k}T00:00:00Z` })).reverse();
const m = pickAllSentTargets(many, "2026-11-20T00:00:00Z");
assert.equal(m.rows.length, 6); assert.equal(m.tooMany, true); assert.equal(m.total, 8);
// 30日より前は外す
assert.equal(pickAllSentTargets([{ property_name: "古い", room_no: "1", created_at: "2026-10-01T00:00:00Z" }], "2026-11-20T00:00:00Z").rows.length, 0);
assert.ok(allSentHeader(4, false, 4).includes("4件") && allSentHeader(6, true, 8).includes("8件"));
console.log("contract-terms-all-sent: PASS");
