// npx tsx app/lib/__tests__/search-mode-area-reading.test.ts
// 2026-12-09 作業員L2: 希望エリアの言葉の読み（駅の人か所在地の人か）。12/09 の補充の実物の desired_area で確かめる
import assert from "node:assert/strict";
import { readAreaWording, areaReadingLine, areaReadingMismatch } from "../search-mode-area-reading";

let n = 0;
const t = (name: string, f: () => void) => { f(); n++; console.log("ok", name); };
const k = (s: string, texts: string[] = []) => readAreaWording(s, texts).kind;

t("全部駅", () => {
  for (const s of ["堺筋本町・松屋町", "大国町・日本橋・谷町九丁目・なんば・難波・長堀橋・心斎橋", "御堂筋線中津から江坂、中央線九条、西九条周辺", "梅田・難波・梅田難波", "天王寺駅周辺", "御堂筋線沿線"]) assert.equal(k(s), "all_station", s);
});
t("全部区・市", () => {
  for (const s of ["浪速区", "大阪市城東区・鶴見区", "浪速区、大正区、西区、西成区、中央区", "大阪 中央区、浪速区、西区", "八尾市", "大阪市"]) assert.equal(k(s), "all_location", s);
});
t("混ざり・町・読めない", () => {
  assert.equal(k("新大阪、東淀川区、淀川区近辺"), "mixed");
  assert.equal(k("北区・福島区・中央区（本町通りまで）・西区の出来るだけ本町に近い方"), "mixed");
  assert.equal(k("ミナミエリア・心斎橋・大阪市中央区"), "town");
  assert.equal(k("吹田、江坂（北摂地域）"), "unread");
  assert.equal(k(""), "none");
});
t("1行", () => {
  assert.equal(areaReadingLine(readAreaWording("堺筋本町・松屋町")), "希望エリアの読み: 全部駅（堺筋本町・松屋町）");
  assert.equal(areaReadingLine(readAreaWording("浪速区")), "希望エリアの読み: 全部区・市（大阪市浪速区）");
  assert.equal(areaReadingLine(readAreaWording("")), "");
});
t("言い直し", () => {
  const r = readAreaWording("堺筋本町・松屋町", ["駅じゃなくて中央区で探してほしいです"]);
  assert.ok(r.restate && r.restate.startsWith("駅じゃなくて"));
  assert.match(areaReadingLine(r), /会話の言い直し/);
  assert.equal(readAreaWording("浪速区", ["駅から徒歩10分以内がいいです"]).restate, null);
});
t("食い違い（記録だけ）", () => {
  const st = readAreaWording("堺筋本町・松屋町");
  assert.equal(areaReadingMismatch(st, { place: "station", needs_check: false }), null);
  assert.equal(areaReadingMismatch(st, { place: "station", needs_check: true }), "読み station・ブレインは要確認");
  assert.equal(areaReadingMismatch(st, { place: "location", needs_check: false }), "読み station・ブレイン location");
  assert.equal(areaReadingMismatch(readAreaWording("新大阪、東淀川区"), { place: "location", needs_check: true }), null);
  assert.equal(areaReadingMismatch(readAreaWording("堺筋本町", ["駅じゃなくて中央区で"]), { place: "location", needs_check: false }), null);
});
t("駅で探す頼み方（A・12/09 の実物）", () => {
  assert.ok(readAreaWording("大阪市平野区", ["我孫子駅から天王寺駅までの間で探して頂いてもいいですか？"]).restate);
  assert.ok(readAreaWording("浪速区", ["JR難波徒歩10分以内で探してて"]).restate);
  assert.ok(readAreaWording("西成区", ["桜川とかも候補に入れてください 難波付近でで"]).restate);
  assert.equal(readAreaWording("西成区", ["中央区付近でお願いします"]).restate, null, "区の付近は駅の頼みではない");
  assert.equal(readAreaWording("堺筋本町", ["難波付近で探して"]).restate, null, "全部駅に同じ向きは添えない");
  assert.ok(readAreaWording("堺筋本町", ["中央区で探してほしい"]).restate, "全部駅に所在地の頼み");
  assert.equal(areaReadingMismatch(readAreaWording("浪速区", ["JR難波徒歩10分以内で探してて"]), { place: "station", needs_check: false }), null);
});
t("距離・時間の言い方（3）", () => {
  for (const s of ["港区から車で30分ぐらいの距離ならどこでも", "梅田から20分以内", "なんば自転車で15分以内エリア", "なんば駅まで30分圏内"]) assert.equal(k(s), "unread", s);
  assert.equal(k("谷町九丁目"), "all_station");
});
t("大阪市内は1回", () => assert.equal(areaReadingLine(readAreaWording("大阪市内")), "希望エリアの読み: 全部区・市（大阪市内）"));

t("区の後ろの括弧に町・駅の語（12/09 統括役の決め）", () => {
  assert.equal(k("北区・福島区・西区（阿波座・江戸堀）"), "town");
  assert.equal(k("浪速区・中央区(堀江、桜川、大国町)"), "town");
});

t("区と駅が同じ名前の語（竹内さんの決め 12/09: 何も付かなければ所在地・駅と書けば駅・文の手がかりで駅）", () => {
  // 何も付かない語 → 所在地
  for (const s of ["阿倍野", "天王寺", "大正", "藤井寺", "福島・都島"]) assert.equal(k(s), "all_location", s);
  assert.equal(areaReadingLine(readAreaWording("天王寺")), "希望エリアの読み: 全部区・市（大阪市天王寺区）・区と駅が同じ名前・何も付いていなければ所在地（竹内さんの決め 12/09）");
  assert.equal(areaReadingLine(readAreaWording("藤井寺")), "希望エリアの読み: 全部区・市（藤井寺市）・区と駅が同じ名前・何も付いていなければ所在地（竹内さんの決め 12/09）");
  // 「駅」付き → 駅
  for (const s of ["天王寺駅", "阿倍野駅"]) assert.equal(k(s), "all_station", s);
  assert.equal(k("天王寺区"), "all_location");
  // 文に駅の手がかり → 言い直しとして添える（ブレインが駅と読める・食い違いに数えない）
  for (const txt of ["天王寺駅の近くがいいです", "御堂筋線の天王寺あたりで", "天王寺から徒歩で通える所"]) {
    const r = readAreaWording("天王寺", [txt]);
    assert.equal(r.kind, "all_location");
    assert.ok(r.restate && /駅の手がかり/.test(r.restate), txt);
    assert.equal(areaReadingMismatch(r, { place: "station", needs_check: false }), null, txt);
  }
  assert.equal(readAreaWording("天王寺", ["天王寺区で探してます"]).restate, null, "区の言い方は駅の手がかりではない");
  // 手がかりが無いのに駅と答えたら食い違い（記録だけ）
  assert.equal(areaReadingMismatch(readAreaWording("大正"), { place: "station", needs_check: false }), "読み location・ブレイン station");
});
t("所在地と決まった町の語（竹内さん 12/26・KB bd51a29b）", () => {
  const r = readAreaWording("柏里・野里・花川");
  assert.equal(r.kind, "all_location", "今までは3つとも読めない語だった");
  assert.deepEqual(r.places, ["大阪市西淀川区"]);
  assert.deepEqual(r.unread, []);
  assert.ok(r.decided && /柏里・野里・花川→西淀川区/.test(r.decided));
  assert.equal(areaReadingLine(r), `希望エリアの読み: 全部区・市（大阪市西淀川区）・${r.decided}`);
  assert.equal(k("柏里周辺"), "all_location", "周辺が付いても同じ");
  assert.equal(k("柏里・塚本"), "mixed", "駅と並ぶ時は混ざり（決めるのはブレイン）");
  // 語の中は置き換えない（部分一致しない）・表に無い語は今まで通り
  const inner = readAreaWording("野里町");
  assert.equal(inner.decided, undefined);
  assert.equal(readAreaWording("浪速区").decided, undefined, "決めの1行は所在地の町の語がある時だけ");
});

console.log(`search-mode-area-reading: ${n} OK`);
