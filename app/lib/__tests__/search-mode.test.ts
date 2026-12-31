// search-mode の試験（実物: search_audits 直近30日でスタッフが検索の形を切り替えた 9人の desired_area・名前なし）
import assert from "node:assert/strict";
import {
  readSearchModeMaterial, searchModeMaterialLine, acceptBrainSearchMode, searchModeMatchesStaff, searchModeCueLeafKey, splitAreaTokens,
} from "../search-mode";
import { CONDITION_FIELDS } from "../condition-map";

const towns = new Set(["南堀江", "北堀江", "堀江", "新町"]);
const stations = new Set(["桜川", "西長堀", "上本町", "北浜", "南森町", "桜ノ宮", "四ツ橋"]);
const read = (desired_area: string) => readSearchModeMaterial({ desired_area, known_towns: towns, known_stations: stations });

// 実物 9件: [desired_area, スタッフが実際に検索した形]
const REAL: Array<[string, "ward" | "station"]> = [
  ["ミナミから徒歩20分県内", "station"],
  ["堺市・商店街近く", "station"],
  ["大阪市内", "ward"],
  ["鶴橋駅・玉造駅・今里駅・布施駅・今里駅周辺", "station"],
  ["寝屋川市・門真市・四條畷市", "ward"],
  ["港区から車で30分ぐらいの距離ならどこでも", "ward"],
  ["西淀川・淀川区・西区・北区・福島区・大阪市都島区・大阪市西区・大阪市北区・大阪市中央区・大阪市浪速区・大阪市天王寺区・都島区・中央区・浪速区・天王寺区・上本町・北浜・南森町・桜ノ宮・四ツ橋", "station"],
  ["大阪市西区（本町駅・阿波座駅・堺筋本町駅）", "ward"],
  ["南堀江・新町・桜川・西長堀", "ward"],
];
let sure = 0, wrong = 0;
for (const [area, staff] of REAL) {
  const m = read(area);
  if (m.certainty === "high") {
    sure++;
    const ok = searchModeMatchesStaff({ place: m.place, needs_check: m.needs_check }, staff);
    if (ok === false) wrong++;
  } else assert.equal(m.needs_check, true, area);
}
// 竹内さん 12/08 の決定（午後: 町の語・周辺は近くの駅／夕方: 市の名前・大阪市内は所在地）の後: 確か 4・要確認 5。
//   確か 4 のうち「南堀江・新町・桜川・西長堀」はスタッフが所在地で検索していたが、決定で駅（近くの駅）が正しい＝スタッフと違うのは 1 だけ
assert.equal(sure, 4, "確か 4・要確認 5");
assert.equal(wrong, 1, "スタッフと違う確かは決定で駅に倒した町の語の1人だけ");
assert.equal(read("南堀江・新町・桜川・西長堀").place, "station");

// 個別
assert.equal(read("寝屋川市・門真市・四條畷市").place, "location", "市の名前は所在地（竹内さん 12/08 夕方）");
// 直近1日の外れ4回（駅の検索に市を混ぜた物）: 3回は所在地・近鉄八尾の混ざる1回は要確認（会話で駅が分かればブレインが駅）
assert.equal(read("大阪市").place, "location");
assert.equal(read("大阪市内難波より").place, "location");
assert.equal(read("八尾市・近鉄八尾").needs_check, true);
assert.ok(read("八尾市・近鉄八尾").cues.some((c) => c.kind === "station_word" && c.text === "近鉄八尾"), "鉄道会社の頭は駅");
assert.equal(readSearchModeMaterial({ desired_area: "堀江周辺" }).place, "station", "町の語は既定の表で駅（近くの駅）");
assert.equal(readSearchModeMaterial({ desired_area: "ミナミ" }).place, "station");
assert.equal(readSearchModeMaterial({ desired_area: "本町周辺" }).cues[0].kind, "around");
assert.equal(readSearchModeMaterial({ desired_area: "西区" }).place, "location", "区は今のまま所在地");
assert.equal(readSearchModeMaterial({ desired_area: "堺市・商店街近く" }).cues.some((c) => c.kind === "landmark"), true);
assert.equal(read("鶴橋駅・玉造駅・今里駅・布施駅・今里駅周辺").place, "station");
assert.equal(read("大阪市内").place, "location", "大阪市内＝大阪市の全区");
assert.equal(read("大阪市内").cues[0].kind, "city_wide");
assert.equal(read("どこでも").needs_check, true);
const dist = read("港区から車で30分ぐらいの距離ならどこでも");
assert.equal(dist.needs_check, true);
assert.ok(dist.cues.some((c) => c.kind === "distance_from"));
assert.ok(!dist.cues.some((c) => c.kind === "ward"), "距離の起点の区は所在地の手掛かりにしない");
const mixed = read("大阪市西区（本町駅・阿波座駅・堺筋本町駅）");
assert.equal(mixed.place, null);
assert.ok(mixed.why[0].includes("混ざる"));
assert.deepEqual(splitAreaTokens("今里駅周辺"), ["今里駅"]);

// 段分け: 条件の段が2つ・第一第二の言い方
const t1 = readSearchModeMaterial({ desired_area: "鶴橋駅・玉造駅", tiers_count: 2 });
assert.equal(t1.candidate, "tiered");
assert.equal(t1.place, "station");
const t2 = readSearchModeMaterial({ desired_area: "西区", messages: [{ ref: "ab12cd34", text: "できれば1LDKがいいですが、無ければ1Kでも大丈夫です" }] });
assert.equal(t2.tiered, true);
assert.equal(t2.cues.find((c) => c.kind === "tier_word")?.ref, "ab12cd34");
assert.equal(readSearchModeMaterial({ desired_area: "西区", messages: [{ ref: "x", text: "特になければ大丈夫です" }] }).tiered, false, "ただの「なければ」は段分けにしない");

// 1行
const line = searchModeMaterialLine(t1);
assert.ok(line.startsWith("検索の形の材料: 候補 段分け（駅）"), line);

// ブレインの決定の受け取り
const okd = acceptBrainSearchMode({ mode: "location", basis: [{ kind: "quote", text: "西区あたりで", ref: "ab12cd34" }], certainty: "high" }, readSearchModeMaterial({ desired_area: "西区" }));
assert.equal(acceptBrainSearchMode({ mode: "location", basis: [{ kind: "quote", text: "寝屋川市で", ref: "x" }], certainty: "high" }, read("寝屋川市・門真市・四條畷市"))?.needs_check, false, "市は所在地で確か（竹内さん 12/08 夕方）");
assert.equal(acceptBrainSearchMode({ mode: "station", basis: [{ kind: "quote", text: "近鉄八尾駅の近くで", ref: "x" }], certainty: "high" }, read("八尾市・近鉄八尾"))?.needs_check, false, "混ざる時は会話で駅が分かればブレインが駅と決めてよい");
assert.equal(okd?.needs_check, false);
assert.equal(okd?.place, "location");
assert.equal(acceptBrainSearchMode({ mode: "location", basis: [], certainty: "high" }, null)?.needs_check, true, "根拠が無ければ要確認");
assert.equal(acceptBrainSearchMode({ mode: "station", basis: [{ kind: "field", text: "x", ref: "desired_area" }], certainty: "high" }, readSearchModeMaterial({ desired_area: "西区" }))?.needs_check, true, "確かな材料と逆なら要確認");
assert.equal(acceptBrainSearchMode({ mode: "both" }, null), null);
assert.equal(acceptBrainSearchMode({ mode: "tiered", place: "station", basis: [{ kind: "quote", text: "第一希望は", ref: "x" }], certainty: "high" }, null)?.place, "station");

// 物差し・葉
assert.equal(searchModeMatchesStaff({ place: "location", needs_check: false }, "ward"), true);
assert.equal(searchModeMatchesStaff({ place: "location", needs_check: true }, "ward"), null);
assert.equal(searchModeMatchesStaff({ place: "station", needs_check: false }, "auto"), null);
assert.equal(searchModeCueLeafKey("town"), "condition:match/field=search_mode/stage=words/cue=town");
assert.ok(CONDITION_FIELDS.some((f) => f.name === "search_mode"));

// 2026-12-09 区切りの書き損じ（/s）: 「s」で切らず、空白で切る
{
  const m = readSearchModeMaterial({ desired_area: "Osaka西区 浪速区" });
  assert.ok(!m.unknown_tokens.some((t) => t === "O" || t === "aka西区"), "s で切らない");
  assert.ok(m.cues.some((c) => c.text === "浪速区"), "空白で切る");
}

// 2026-12-09 B: 駅近は検索の形の票に入れない
{
  const m = readSearchModeMaterial({ desired_area: "浪速区", messages: [{ ref: "x", text: "駅徒歩10分以内がいいです" }] });
  assert.equal(m.vote.station, 0);
  assert.equal(m.place, "location");
  assert.ok(m.cues.some((c) => c.kind === "walk_from_station"), "手掛かりとしては並べる");
}

// 2026-12-26 W2（竹内さんの決め 12/26・KB bd51a29b・問い d596a38e）: 柏里・野里・花川は所在地（西淀川区）で探す
{
  const m = readSearchModeMaterial({ desired_area: "柏里・野里・花川" });
  assert.deepEqual(m.cues.map((c) => c.kind), ["town_ward", "town_ward", "town_ward"], "所在地と決まった町の語");
  assert.equal(m.place, "location");
  assert.equal(m.certainty, "high");
  assert.deepEqual(m.unknown_tokens, [], "読めない語にしない（今までは3つとも読めなかった）");
  assert.equal(readSearchModeMaterial({ desired_area: "柏里周辺" }).cues[0].kind, "town_ward", "周辺が付いても駅（around）にしない");
  // 12/08 の決め（町の語は近くの駅）は今のまま・決まりには広げない
  assert.equal(readSearchModeMaterial({ desired_area: "堀江周辺" }).place, "station");
  assert.equal(readSearchModeMaterial({ desired_area: "歌島・姫里" }).cues.some((c) => c.kind === "town_ward"), false, "表に無い同じ区の町は所在地の語にしない");
  // 駅と混ざる時は混ざり（要確認・ブレインが会話で決める）
  const mix = readSearchModeMaterial({ desired_area: "柏里・塚本駅" });
  assert.equal(mix.place, null);
  assert.equal(mix.needs_check, true);
  assert.equal(searchModeCueLeafKey("town_ward"), "condition:match/field=search_mode/stage=words/cue=town_ward");
}

console.log("search-mode: ok");
