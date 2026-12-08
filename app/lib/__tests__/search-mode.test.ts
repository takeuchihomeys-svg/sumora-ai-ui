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
assert.equal(wrong, 0, "確かと出した物はスタッフと全部同じ");
assert.equal(sure, 3, "確か 3・要確認 6");

// 個別
assert.equal(read("寝屋川市・門真市・四條畷市").place, "location");
assert.equal(read("鶴橋駅・玉造駅・今里駅・布施駅・今里駅周辺").place, "station");
assert.equal(read("大阪市内").place, "location");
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
const okd = acceptBrainSearchMode({ mode: "location", basis: [{ kind: "quote", text: "寝屋川市あたりで", ref: "ab12cd34" }], certainty: "high" }, read("寝屋川市・門真市・四條畷市"));
assert.equal(okd?.needs_check, false);
assert.equal(okd?.place, "location");
assert.equal(acceptBrainSearchMode({ mode: "location", basis: [], certainty: "high" }, null)?.needs_check, true, "根拠が無ければ要確認");
assert.equal(acceptBrainSearchMode({ mode: "station", basis: [{ kind: "field", text: "x", ref: "desired_area" }], certainty: "high" }, read("寝屋川市・門真市・四條畷市"))?.needs_check, true, "確かな材料と逆なら要確認");
assert.equal(acceptBrainSearchMode({ mode: "both" }, null), null);
assert.equal(acceptBrainSearchMode({ mode: "tiered", place: "station", basis: [{ kind: "quote", text: "第一希望は", ref: "x" }], certainty: "high" }, null)?.place, "station");

// 物差し・葉
assert.equal(searchModeMatchesStaff({ place: "location", needs_check: false }, "ward"), true);
assert.equal(searchModeMatchesStaff({ place: "location", needs_check: true }, "ward"), null);
assert.equal(searchModeMatchesStaff({ place: "station", needs_check: false }, "auto"), null);
assert.equal(searchModeCueLeafKey("town"), "condition:match/field=search_mode/stage=words/cue=town");
assert.ok(CONDITION_FIELDS.some((f) => f.name === "search_mode"));

console.log("search-mode: ok");
