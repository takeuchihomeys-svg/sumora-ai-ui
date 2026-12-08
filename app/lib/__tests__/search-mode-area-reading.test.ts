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

t("阿倍野だけ＝所在地（竹内さん 12/09）", () => {
  assert.equal(k("阿倍野"), "all_location");
  assert.equal(areaReadingLine(readAreaWording("阿倍野")), "希望エリアの読み: 全部区・市（大阪市阿倍野区）・阿倍野＝所在地（竹内さんの決め 12/09）");
  assert.equal(k("阿倍野駅"), "all_station", "駅と書いた時は駅");
  assert.notEqual(k("天王寺"), "all_location", "決めの無い語は区にしない");
});

t("区と駅が同じ名前の語だけ＝決め待ち（12/09）", () => {
  for (const s of ["天王寺", "大正", "藤井寺", "福島・都島"]) assert.equal(k(s), "unread", s);
  assert.match(areaReadingLine(readAreaWording("天王寺")), /区と駅が同じ名前・竹内さんの決め待ち/);
  assert.equal(k("天王寺駅"), "all_station");
  assert.equal(k("天王寺区"), "all_location");
  assert.equal(areaReadingMismatch(readAreaWording("大正"), { place: "station", needs_check: false }), null);
});

console.log(`search-mode-area-reading: ${n} OK`);
