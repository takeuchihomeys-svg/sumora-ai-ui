// 2026-12-01 作業員D: お客様の頼み事の地図（葉の一生・聞き返し・穴）
// 実行: npx tsx scripts/lib/__tests__/asks-map.test.ts
import assert from "node:assert/strict";
import { asksMapOf, asksMapTally, asksMapGaps, asksMapLines, sameThing } from "../asks-map";

const D = (d: number, h: number) => new Date(Date.UTC(2026, 10, d, h)).toISOString();
const msgs = [
  { sender: "customer", text: "初期費用はいくらですか？", at: D(1, 1) },
  { sender: "staff", text: "初期費用は約25万円です！！", at: D(1, 2) },
  { sender: "customer", text: "ペットは飼えますか？", at: D(1, 3) },
  { sender: "staff", text: "管理会社に確認させて頂きます！！", at: D(1, 4) },
  { sender: "customer", text: "初期費用ってもう少し安くなりますか？", at: D(2, 1) },
  { sender: "staff", text: "お調べして改めてご連絡致します", at: D(2, 2) },
  { sender: "customer", text: "了解です", at: D(6, 1) },
  { sender: "staff", text: "よろしくお願い致します", at: D(6, 2) },
  { sender: "customer", text: "今の通の問いはいつですか？", at: D(6, 3) },
];
const leaves = asksMapOf({ msgs, aix: [], nowMs: Date.parse(D(6, 4)) });
assert.equal(leaves.length, 3); // 今の番（最後のこちらの通の後）の問いは葉にしない
assert.equal(leaves[0].state, "answered");
assert.equal(leaves[1].topic, "property"); assert.equal(leaves[1].state, "lapsed"); // 確認の約束から5日・果たしていない
assert.equal(leaves[2].topic, "cost"); assert.equal(leaves[2].reAsked, false); // 12/01 夜の直し: 「もう少し安くなりますか」は別の問い（同じ言葉が無い）＝聞き返しではない
// 約束の後に AIX で果たした＝kept
const kept = asksMapOf({ msgs: msgs.slice(0, 4).concat([{ sender: "staff", text: "[画像]", at: D(1, 6) }]), aix: [{ aix_type: "property_check_result", at: D(1, 5) }], nowMs: Date.parse(D(1, 7)) });
assert.equal(kept[1].state, "kept");
const t = asksMapTally([leaves]);
assert.equal(t.leaves, 3); assert.equal(t.byTopic.property.lapsed, 1); assert.equal(t.byTopic.cost.reAsked, 0);
const g = asksMapGaps(t, "2026-12-01", 1);
assert.ok(g.some((x) => x.what === "頼み事の約束の抜け: 物件の中身" && x.foundation === "n.asks" && x.cause === "material"));
assert.ok(!g.some((x) => x.what === "頼み事の聞き返し: 費用"));
assert.ok(asksMapLines(t)[0].includes("葉 3"));
// 聞き返し＝答えた後に同じ物件・同じ言葉でまた聞いた（12/01 夜 統括役の条件）
const D2 = (h: number) => new Date(Date.UTC(2026, 10, 3, h)).toISOString();
const re = asksMapOf({ msgs: [
  { sender: "customer", text: "アーバネックスの初期費用はいくらですか？", at: D2(1) },
  { sender: "staff", text: "初期費用は約25万円です！！", at: D2(2) },
  { sender: "customer", text: "レジデンスの初期費用はいくらですか？", at: D2(3) },
  { sender: "staff", text: "約20万円です！！", at: D2(4) },
  { sender: "customer", text: "アーバネックスの初期費用は結局いくらになりますか？", at: D2(5) },
  { sender: "staff", text: "約25万円です", at: D2(6) },
], aix: [], nowMs: Date.parse(D2(7)) });
assert.deepEqual(re.map((l) => l.reAsked), [false, false, true]); // 別の物件の費用は聞き返しではない・同じ物件はまた聞いた
assert.equal(sameThing("初期費用はいくらですか", "初期費用を教えてください"), false);
console.log("asks-map: ok");
