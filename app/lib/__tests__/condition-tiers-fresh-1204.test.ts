// 2026-12-04 作業員L 2代目（作業員C の新しい34件で見つけた読みの外れ・統括役の頼み）
// 実行: npx tsx app/lib/__tests__/condition-tiers-fresh-1204.test.ts
// 字は C の束 condition-fresh-1204.json の実物（名前なし）
import assert from "node:assert/strict";
import { buildConditionTiers, lineSectionStations, areaClauseForStrength, areaExamplesFirstOn, sizePlanOn, bracketAllStations } from "../condition-tiers";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const ON = { PROPERTY_CONDITION_TIERS: "on" };
const EX = { ...ON, CONDITION_TIERS_AREA_EXAMPLES: "on" };
const SZ = { ...ON, CONDITION_TIERS_SIZE_PLAN: "on" };
const area = (a: string, env: Record<string, string>) => buildConditionTiers({ form: { area: a }, env })!.parts.filter((p) => p.item === "area").map((p) => `${p.strength}:${p.text}`);

t("新しいスイッチ2つは既定 off・名簿に off（地域・㎡と間取り）", !areaExamplesFirstOn({}) && !sizePlanOn({}) && ["CONDITION_TIERS_AREA_EXAMPLES", "CONDITION_TIERS_SIZE_PLAN"].every((n) => STAGED_SWITCHES.some((s) => s.name === n && s.defaultStage.kind === "off")));
// #1 例の並びの「など」
const a10 = "東成区付近(駅だと鶴橋、玉造、今里、布施など)";
t("#1 off: 今まで通り「布施など」は第二", area(a10, ON).includes("second:布施など"));
t("#1 on: 「布施など」は第一の説明", area(a10, EX).includes("first:布施など") && !area(a10, EX).some((x) => x.startsWith("second:")));
const a12 = "大阪市西区(本町駅、阿波座駅、堺筋本町駅など)";
t("#1 on: 括弧の中の「〇〇駅」の例は要確認にしない・など は第一", !area(a12, EX).some((x) => x.startsWith("unsure:")) && area(a12, EX).includes("first:堺筋本町駅など"));
t("#1 on でも駅と地名が混ざる括弧は要確認のまま（D の読み合わせ）", area("西区(本町駅、堀江)", EX).some((x) => x.startsWith("unsure:")) && !bracketAllStations("西区(本町駅、堀江)") && bracketAllStations("西区(本町駅、阿波座駅、堺筋本町駅など)"));
t("#1 on でも地名の並びの括弧（D の cr024）は要確認のまま", area("中央区(堀江、桜川、大国町)", EX).some((x) => x.startsWith("unsure:")));
t("#1 on でも「〜なども」は今まで通り（並び・第一）", !area("梅田、なんばなども", EX).some((x) => x.startsWith("second:")));
// #2 範囲の「どこでも」
const a24 = "港区から車で30分ぐらいの距離ならどこでも";
t("#2 off: 今まで通り第二", area(a24, ON).includes(`second:${a24}`));
t("#2 on: 第一（第二の足しにしない）", area(a24, EX).includes(`first:${a24}`) && buildConditionTiers({ form: { area: a24 }, env: EX })!.tiers.length === 1);
t("強さを読む前に外す字（純関数）", areaClauseForStrength("布施など") === "布施" && areaClauseForStrength("車で30分ならどこでも") === "車で30分");
// #3 線の区間
const sec = lineSectionStations("御堂筋　中津〜本町");
t("#3 区間の駅（線の名前に「線」が無くても）", JSON.stringify(sec?.stations) === JSON.stringify(["中津", "梅田", "淀屋橋", "本町"]));
t("#3 逆向き・駅つき・堺筋線", JSON.stringify(lineSectionStations("堺筋線 日本橋駅〜北浜駅")?.stations) === JSON.stringify(["北浜", "堺筋本町", "長堀橋", "日本橋"]));
t("#3 線が読めない・両端が同じ線に無い時は null", lineSectionStations("中津〜本町") === null && lineSectionStations("御堂筋 中津〜京橋") === null);
const t5off = buildConditionTiers({ form: { area: "御堂筋　中津〜本町" }, env: ON })!;
t("#3 off: 今まで通り（駅 0・要確認）", t5off.area!.stations.length === 0 && t5off.parts.some((p) => p.item === "area" && p.strength === "unsure"));
const t5 = buildConditionTiers({ form: { area: "御堂筋　中津〜本町" }, env: EX })!;
t("#3 on: 段のエリアの駅に入る・要確認にしない", t5.area!.stations.length === 4 && !t5.parts.some((p) => p.item === "area" && p.strength === "unsure"));
// #4 頭に「〜」の間取り
t("#4 off: 「〜2ldk」は今まで通り 2LDK", JSON.stringify(buildConditionTiers({ form: { floor_plan: "〜2ldk" }, env: ON })!.tiers[0].floor_plans) === JSON.stringify(["2LDK"]));
t("#4 on: 「〜2ldk」は 1K〜2LDK", JSON.stringify(buildConditionTiers({ form: { floor_plan: "〜2ldk" }, env: SZ })!.tiers[0].floor_plans) === JSON.stringify(["1K", "1DK", "1LDK", "2K", "2DK", "2LDK"]));
t("#4 「1LDK〜」（後ろに〜）は今まで通り", JSON.stringify(buildConditionTiers({ form: { floor_plan: "1LDK〜" } })!.tiers[0].floor_plans) === JSON.stringify(["1LDK"]));
// #5 ㎡の下限
const sq = (fp: string, env: Record<string, string> = SZ) => buildConditionTiers({ form: { floor_plan: fp }, env })!.tiers[0].floor_area_min;
t("#5 off: 言い切った㎡も今まで通り下限にしない", sq("35平米以上", ON) === null && sq("40平米", ON) === null);
t("#5 on: 間取りと同じ節の㎡は下限にしない（D の読み合わせ）", sq("2LDKまたは50m2以上の1LDK") === null);
t("#5 言い切った㎡は下限", sq("35平米以上") === 35 && sq("40平米") === 40);
t("#5 幅は下の数（holdout ch016）", sq("広さ40〜60平米") === 40);
t("#5 柔らかい言葉の㎡は下限にしない（今まで通り）", sq("できれば40平米") === null && sq("広め40㎡以上あれば嬉しい") === null);
// #6 家賃の「10前後」（CONDITION_TIERS_BARE_UNITS の線・既定 off）
const rent = (r: string, env: Record<string, string>) => buildConditionTiers({ form: { rent: r }, env })!.tiers[0].rent_max;
t("#6 off: 「10前後」は読まない（今まで通り）", rent("10前後", ON) === null);
t("#6 BARE_UNITS on: 「10前後」は10万", rent("10前後", { ...ON, CONDITION_TIERS_BARE_UNITS: "on" }) === 100000);
t("#6 管理費込みの家賃は今まで通り読む", rent("管理費など込みで5〜6万", ON) === 60000 && rent("8万-12万*管理費込", ON) === 120000);
console.log(`condition-tiers-fresh-1204 ok ${n}`);
