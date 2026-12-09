// npx tsx app/lib/__tests__/brain-cond-object-source.test.ts
// 2026-12-09 作業員F: ブレインの condition_change_type を出口で消す番（送った範囲・指し示し・持ち込み）。文は本番の実物（名前・物件名は伏せた）
import assert from "node:assert/strict";
import { condObjectDropOf, applyCondObjectSource, markCondObjectCandidate } from "../brain-cond-object-source";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const drop = (text: string, o: { img?: boolean; sent?: boolean; cct?: string } = {}) =>
  condObjectDropOf({ text, hasPropertyImage: !!o.img, sentAny: o.sent ?? true, conditionChangeType: o.cct ?? "equip_add" });
const dropped = (text: string, o?: { img?: boolean; sent?: boolean; cct?: string }) => { const d = drop(text, o); return !!d && !d.kept; };

// ── 消す（実物）
t("3bc32fb5 12/08 18:40 送った範囲の設備の問い", () => assert.ok(dropped("ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？")));
t("3bc32fb5 12/09 朝 物件の資料の画像だけ（画像の通は text に入らない）", () => assert.ok(dropped("", { img: true })));
t("3ec3e8a4 12/08 17:57 物件の資料の画像だけ（pickup_request）", () => assert.ok(dropped("", { img: true, cct: "pickup_request" })));
t("af78236a 12/07 16:36 URL＋「ここなんですけど、」", () => assert.ok(dropped("https://suumo.jp/chintai/bc_000000000000/\nここなんですけど、")));
t("ここは募集してますか？", () => assert.ok(dropped("ここは募集してますか？")));
t("ここって12階空いてるんですか？", () => assert.ok(dropped("ここって12階空いてるんですか？")));
t("この中で一番駅に近いのは", () => assert.ok(dropped("送ってもらった中でペット可はどれですか？")));

// ── 残す（本当の条件の変更・実物）
t("出せて5万まで", () => assert.equal(drop("わかりました\n出せて5万までです。すみません", { cct: "rent_change" }), null));
t("築浅物件をピックアップしてください", () => assert.equal(drop("ありがとうございます。\n築浅物件をピックアップしてください。"), null));
t("2LDKまで広げると", () => assert.equal(drop("やっぱ2LDKまで広げると予算超えちゃいますかね？", { cct: "layout_change" }), null));
t("条件変更して探していただきたい", () => assert.equal(drop("何度も条件変更してすみません\n〇〇、△△の1Kで住める\nオートロックつき、独立洗面台、管理費諸々込みで8万の家を探していただきたいです。", { cct: "multi" }), null));
t("地域をずらして・浴室広め", () => assert.equal(drop("少し地域をずらして市内から外れるとして、\nただ新大阪からは離れすぎない場所だと\nまた変わりますか？？\n浴室、キッチンも広めだと有り難いです", { cct: "multi" }), null));
t("この物件以外で近く", () => assert.equal(drop("この物件以外で近くありますか？"), null));
t("もう少し駅から近い物件", () => assert.equal(drop("もう少し駅から近い物件ないでしょうか"), null));
t("送った物件が無い会話の「ピックアップされてるとこ」は消さない", () => assert.equal(drop("ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？", { sent: false }), null));
t("値が無い・none は何もしない", () => { assert.equal(drop("ここは募集してますか？", { cct: "" }), null); assert.equal(drop("ここは募集してますか？", { cct: "none" }), null); });

// ── 当たるが条件の言い方が残る（消さない）
t("af78236a 12/07 16:35 保証金かからないとこがいい＋URL は消さない", () => {
  const d = drop("保証金かからないとこがいいです\nhttps://suumo.jp/chintai/bc_000000000000/");
  assert.ok(d && d.kept, JSON.stringify(d));
});
t("画像＋「家賃6万以内で探してほしい」は消さない", () => { const d = drop("家賃6万以内で探して欲しいです", { img: true, cct: "rent_change" }); assert.ok(d === null || d.kept, JSON.stringify(d)); });

t("試験 q092 「ここは最短…？」＋「10月後半くらいに入れるところとかありますか？」は消さない", () => { const d = drop("見てきました。\nここは最短11月中旬でしょうか？\n10月後半くらいに入れるところとかありますか？"); assert.ok(d?.kept, JSON.stringify(d)); });
t("試験 q183 「6万を切る物件ってどんな感じですか？」＋資料の画像は消さない", () => { const d = drop("6万を切る物件ってどんな感じですか？", { img: true }); assert.ok(d?.kept, JSON.stringify(d)); });
t("試験 q079 「白基調の部屋はあんまりないですかね？」＋送って下さってる部屋の初期費用は消さない", () => { const d = drop("白基調の部屋はあんまりないですかね？\n送って下さってる部屋は初期費用はいくらですか？"); assert.ok(d?.kept, JSON.stringify(d)); });

// ── スイッチ
t("off（既定）は parsed を変えない", () => {
  const p: Record<string, unknown> = { condition_change_type: "equip_add" };
  const marks: Record<string, number> = {};
  applyCondObjectSource(p, { text: "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？", hasPropertyImage: false, sentAny: true }, marks, "x", {});
  assert.deepEqual(p, { condition_change_type: "equip_add" }); assert.deepEqual(marks, {});
});
t("on で消す番は null・元の値と印を残す", () => {
  const p: Record<string, unknown> = { condition_change_type: "equip_add" };
  const marks: Record<string, number> = {};
  applyCondObjectSource(p, { text: "ピックアップされてるとこから温水洗浄便座付きの部屋ありますか？", hasPropertyImage: false, sentAny: true }, marks, "x", { BRAIN_COND_OBJECT_SOURCE: "on" });
  assert.deepEqual(p, { condition_change_type: null, condition_change_type_raw: "equip_add" }); assert.deepEqual(marks, { cond_object_source: 1 });
});
t("on でも条件の言い方が残る番は消さない（印 kept）", () => {
  const p: Record<string, unknown> = { condition_change_type: "equip_add" };
  const marks: Record<string, number> = {};
  applyCondObjectSource(p, { text: "保証金かからないとこがいいです\nhttps://suumo.jp/x/", hasPropertyImage: false, sentAny: true }, marks, "x", { BRAIN_COND_OBJECT_SOURCE: "on" });
  assert.equal(p.condition_change_type, "equip_add"); assert.deepEqual(marks, { cond_object_source_kept: 1 });
});
t("影の印 cond_object_cand: off は付けない・on で当たる番だけ", () => {
  const a: Record<string, number> = {}; markCondObjectCandidate({ text: "ここは募集してますか？", hasPropertyImage: false, sentAny: true }, a, {}); assert.deepEqual(a, {});
  const b: Record<string, number> = {}; markCondObjectCandidate({ text: "ここは募集してますか？", hasPropertyImage: false, sentAny: true }, b, { BRAIN_COND_OBJECT_SOURCE: "on" }); assert.deepEqual(b, { cond_object_cand: 1 });
  const c: Record<string, number> = {}; markCondObjectCandidate({ text: "出せて5万までです", hasPropertyImage: false, sentAny: true }, c, { BRAIN_COND_OBJECT_SOURCE: "on" }); assert.deepEqual(c, {});
});
console.log(`${n} ok`);
