// app/lib/__tests__/aix-property-choices.test.ts — AIX の物件の一覧（2026-12-06 作業員A・竹内さん「AIX ツールの物件から選択できるように」）
//   実行: npx tsx app/lib/__tests__/aix-property-choices.test.ts
import assert from "node:assert/strict";
import { buildAixPropertyChoices, choiceKey, mmdd, aixPropertyChoiceOn } from "../aix-property-choices";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`  OK  ${name}`); };

t("スイッチは既定 off", () => { assert.equal(aixPropertyChoiceOn(undefined), false); assert.equal(aixPropertyChoiceOn("on"), true); });
t("日付の札は JST の月/日", () => { assert.equal(mmdd("2026-12-03T02:10:28Z"), "12/03"); assert.equal(mmdd("2026-12-05T16:30:00Z"), "12/06"); });
t("鍵: 号室の頭の0・号室の字は同じ部屋・号室なしは建物だけ・読めない名前は null", () => {
  assert.equal(choiceKey("テスト難波 レジデンス", "0505"), choiceKey("テスト難波レジデンス", "505号室"));
  assert.notEqual(choiceKey("テスト難波レジデンス", "505"), choiceKey("テスト難波レジデンス", null));
  assert.equal(choiceKey("物件", "101"), null);
});
t("★ 同じ部屋は1つにまとめ・新しい順・札で出所が分かる（12/06 3d2b1f6a の形）", () => {
  const r = buildAixPropertyChoices({
    pickups: [{ id: 192600, property_name: "テストセレニテ", room_no: "1002", created_at: "2026-12-06T01:55:58Z", sent_at: null, status: "pending", page_image_url: "https://x/p1.png", pdf_blob_url: "https://x/a.pdf" }],
    sent: [{ property_name: "テスト難波ラフィーネ", room_no: "", sent_at: "2026-12-03T02:10:28Z", channel: "check", source: "aix:property_check_result" }],
    sentImages: [{ property_name: "テスト難波ラフィーネ", room_no: "505", channel: "check", created_at: "2026-12-03T02:10:20Z", image_url: "https://x/c.png" }],
    estimates: [],
    customer: [],
  });
  assert.equal(r[0].label, "テストセレニテ 1002");
  assert.deepEqual(r[0].badges, ["売上サポ 12/06"]);
  assert.equal(r[0].pickupId, 192600);
  assert.equal(r[0].pdfUrl, "https://x/a.pdf");
  assert.deepEqual(r[0].imageUrls, ["https://x/p1.png"]);
  // 号室なしの物件確認の記録は、同じ建物の号室のある物（505）が1つだけなので寄せる
  assert.equal(r.length, 2);
  const r505 = r.find((x) => x.room === "505")!;
  assert.match(r505.badges[0], /^お客様が送った（12\/03 確認）$/);
  assert.deepEqual(r505.imageUrls, ["https://x/c.png"]);
});
t("見積: 送った見積書の画像・見積の記録の札", () => {
  const r = buildAixPropertyChoices({
    pickups: [{ id: 5, property_name: "テストA", room_no: "201", created_at: "2026-12-01T00:00:00Z", sent_at: "2026-12-01T01:00:00Z", status: "sent", page_image_url: "https://x/a1.png" }],
    sent: [],
    sentImages: [{ property_name: "テストA", room_no: "201", channel: "estimate", created_at: "2026-12-02T00:00:00Z", image_url: "https://x/est.png" }],
    estimates: [{ property_name: "テストA", room_no: "201", created_at: "2026-12-02T00:00:05Z" }],
    customer: [],
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].estimateImageUrl, "https://x/est.png");
  assert.equal(r[0].hasEstimateRecord, true);
  assert.deepEqual(r[0].badges, ["見積 12/02", "見積 12/02 送った", "12/01 送った"]);
  assert.deepEqual(r[0].imageUrls, ["https://x/a1.png"]); // 見積書の画像は資料の画像に入れない
});
t("お客様が指した物件（引き継ぎ）も入る・画像つき", () => {
  const r = buildAixPropertyChoices({ pickups: [], sent: [], sentImages: [], estimates: [], customer: [{ name: "テストB", room: "302", at: "2026-12-05T00:00:00Z", imageUrls: ["https://x/b.png"] }] });
  assert.equal(r[0].label, "テストB 302"); assert.deepEqual(r[0].sources, ["customer"]); assert.deepEqual(r[0].imageUrls, ["https://x/b.png"]);
});
t("最大件数で切る", () => {
  const pickups = Array.from({ length: 30 }, (_, k) => ({ id: k + 1, property_name: `テスト建物${k}`, room_no: "101", created_at: new Date(Date.UTC(2026, 11, 1, 0, k)).toISOString(), sent_at: null, status: "pending" }));
  const r = buildAixPropertyChoices({ pickups, sent: [], sentImages: [], estimates: [], customer: [] }, 20);
  assert.equal(r.length, 20); assert.equal(r[0].name, "テスト建物29");
});
console.log(`aix-property-choices: ${pass} pass / 0 fail`);
