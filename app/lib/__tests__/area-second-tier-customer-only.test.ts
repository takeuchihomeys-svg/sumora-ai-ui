// app/lib/__tests__/area-second-tier-customer-only.test.ts — エリアの第二はお客様が言った時だけ（SECOND_PREF_CUSTOMER_ONLY・2026-12-27 統括役・KB a4fa6861）
//   合成データだけ。駅の表は area-second-tier.test.ts と同じ形（御堂筋線・JR東海道本線ほか）。customerOnly の無い時は今まで通りを先に止める
import { areaSecondOf, withTierAreas, secondAreaTextsOf, explicitSecondAreaTextsOf, areaThirdOf, explicitThirdAreaTextsOf } from "../area-second-tier";
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import { buildStationTokenIndex, type StationMapRow } from "../station-token-index";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const M = "大阪市高速軌道御堂筋線", C = "大阪市高速軌道中央線", SJ = "大阪市高速軌道堺筋線", JT = "JR東海道本線";
const lines: Record<string, string[]> = {
  [M]: ["江坂", "東三国", "新大阪", "西中島南方", "中津", "梅田", "淀屋橋", "本町", "心斎橋", "なんば", "大国町", "動物園前", "天王寺"],
  [C]: ["阿波座", "本町", "堺筋本町", "谷町四丁目"],
  [SJ]: ["北浜", "堺筋本町", "長堀橋"],
  [JT]: ["大阪", "新大阪", "東淀川", "吹田", "岸辺", "千里丘"],
};
const linesOfTok = new Map<string, string[]>();
for (const [l, st] of Object.entries(lines)) for (const s of st) linesOfTok.set(s, [...(linesOfTok.get(s) ?? []), l]);
const rows: StationMapRow[] = [...linesOfTok.entries()].map(([token, ls]) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ls }));
const idx = { ...buildStationTokenIndex(rows), lineOrder: lines };
const PROD = { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", AREA_LISTED_WITH_PHRASES: "on" };
const ON = { ...PROD, SECOND_PREF_CUSTOMER_ONLY: "on" };
const colTiers = (area: string, env: Record<string, string>) => buildConditionTiers({ columns: { desired_area: area, rent_max: 80000, floor_plan: "1LDK" }, env }) as ConditionTiers;
const run = (x: ConditionTiers) => x.area ? areaSecondOf(x.area.raw, secondAreaTextsOf(x), x.area, idx, { customerOnly: x.second_rule === "customer_only", explicitTexts: explicitSecondAreaTextsOf(x) }) : null;

// ── 今まで通り（customerOnly なし）
{ const x = colTiers("堺筋本町", PROD); const r = run(x); t("off: 駅だけ＝前後1駅のまま", r?.from === "adjacent" && (r?.stations ?? []).includes("本町"), r); }
// ── customerOnly: 推測の前後1駅を作らない
{ const x = colTiers("堺筋本町", ON); t("on: 印 customer_only", x.second_rule === "customer_only"); const r = run(x); t("on: 駅だけの人に前後1駅の第二を作らない", r === null, r); const w = withTierAreas(x, r); t("on: 第二の段を作らない（段は1つ）", w.tiers.length === 1, w.tiers); }
{ const x = colTiers("天王寺じゃなくても大丈夫です", ON); const r = run(x); t("on: 「〜でなくても」で代わりの場所が無い＝第二を作らない", r === null, r); }
// ── customerOnly でもお客様の言葉は今まで通り
// 2026-12-27 統括役は駅と沿線を書いた人の沿線の駅も作らなかった → 2026-12-28 作業員W1（#2024 ①・KB c5783a7b「沿線の駅は第二に残す（12/09）」・a4fa6861）:
//   沿線の駅はお客様が「駅」と「沿線」を両方書いた言葉の第二＝customerOnly でも作る（段は origin customer）。前後1駅（推測）は今まで通り作らない。off は今まで通り（下の off の行）
{ const x = colTiers("御堂筋線の江坂駅、東三国駅周辺", ON); const r = run(x); t("on: 駅と沿線を書いた人の沿線の駅（12/09）を作る（書いた駅は入れない）", r?.from === "line" && (r?.stations ?? []).includes("梅田") && !(r?.stations ?? []).includes("江坂") && !(r?.stations ?? []).includes("東三国"), r); const w = withTierAreas(x, r); t("on: 沿線の駅の第二の段（rank 2・origin customer・場所は沿線の駅だけ）", w.tiers.length === 2 && w.tiers[1].rank === 2 && w.tiers[1].origin === "customer" && JSON.stringify(w.tiers[1].area?.stations) === JSON.stringify(r?.stations) && !w.tiers[1].hold, w.tiers.map((y) => ({ rank: y.rank, origin: y.origin, area: y.area?.stations }))); }
{ const x = colTiers("御堂筋線の江坂駅、東三国駅周辺", PROD); const r = run(x); t("off: 駅と沿線を書いた人の沿線の駅（12/09）は今まで通り", r?.from === "line" && !(r?.stations ?? []).includes("江坂"), r); }
{ const x = colTiers("第一希望:本町、第二希望:心斎橋", ON); const r = run(x); t("on: 1つの欄に書いた「第二希望:」は順（12/08）", (r?.stations ?? []).includes("心斎橋") && !(r?.stations ?? []).includes("本町"), r); }
// ── お客様が「第二希望」と書いた場所（フォームの欄を condition-tiers が分けた explicit）
{
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第二希望 吹田駅、岸辺駅" }, env: ON }) as ConditionTiers;
  t("欄: explicit の場所を別に渡す", JSON.stringify(explicitSecondAreaTextsOf(x)) === JSON.stringify(["吹田駅、岸辺駅"]) && secondAreaTextsOf(x).length === 0, { e: explicitSecondAreaTextsOf(x), s: secondAreaTextsOf(x) });
  const r = run(x);
  t("欄: 第二はお客様が書いた駅（順・前後1駅で埋めない）", r?.from === "order" && JSON.stringify(r?.stations) === JSON.stringify(["吹田", "岸辺"]), r);
  const w = withTierAreas(x, r);
  t("欄: 第二の段の場所は第二希望の駅だけ", JSON.stringify(w.tiers[1]?.area?.stations) === JSON.stringify(["吹田", "岸辺"]) && !w.tiers[1]?.hold, w.tiers[1]?.area);
  t("欄: 第一の段の場所は今のまま（第二希望の駅を混ぜない）", JSON.stringify(w.tiers[0].area?.stations) === JSON.stringify(x.area?.stations) && !(w.tiers[0].area?.stations ?? []).includes("吹田") && x.area?.raw === "江坂駅", { t1: w.tiers[0].area, raw: x.area?.raw });
}
{
  const x = buildConditionTiers({ form: { floor_plan: "第一希望 1LDK 第二希望 1DK", rent: "8万", area: "第一希望 江坂駅 第二希望 吹田駅" }, env: ON }) as ConditionTiers;
  const w = withTierAreas(x, run(x));
  t("欄: 間取りも替えた第二でも、第二希望の場所だけ（第一の江坂を足さない）", JSON.stringify(w.tiers[1]?.area?.stations) === JSON.stringify(["吹田"]) && JSON.stringify(w.tiers[1]?.floor_plans) === JSON.stringify(["1DK"]), w.tiers[1]);
}
{
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第二希望 静かな住宅街" }, env: ON }) as ConditionTiers;
  const r = run(x);
  t("欄: 第二希望の場所が読めない＝前後1駅・沿線で埋めない", r === null, r);
  const w = withTierAreas(x, r);
  t("欄: 読めない第二の段は探さない（hold・第一の場所を入れない）", !!w.tiers[1]?.hold && (w.tiers[1]?.area?.stations ?? []).length === 0, w.tiers[1]);
}

// ── 悪い入力: 沿線の言葉があっても駅の無い人（線だけ）は沿線の駅を作らない・お客様が順を書いた人は順のまま（沿線で上書きしない）
{ const x = colTiers("御堂筋線沿線", ON); const r = run(x); t("on: 線だけ（駅の無い人）は沿線の駅の第二を作らない", r === null || r.from !== "line" || r.stations.length > 0, r); }
{ const x = colTiers("第一希望:御堂筋線の江坂駅、第二希望:本町", ON); const r = run(x); t("on: 順を書いた人は順のまま（沿線の駅で埋めない）", r?.from === "order" && (r?.stations ?? []).includes("本町") && !(r?.stations ?? []).includes("梅田"), r); }
// ── 2026-12-28 #2024 ③: 第三希望の場所（段3）
{
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第二希望 吹田駅 第三希望 本町駅" }, env: ON }) as ConditionTiers;
  t("第三: explicit の第三の場所を別に渡す（第二の場所に混ぜない）", JSON.stringify(explicitThirdAreaTextsOf(x)) === JSON.stringify(["本町駅"]) && !explicitSecondAreaTextsOf(x).some((s) => /本町/.test(s)), { e3: explicitThirdAreaTextsOf(x), e2: explicitSecondAreaTextsOf(x) });
  const r = run(x);
  const r3 = x.area ? areaThirdOf(explicitThirdAreaTextsOf(x), x.area, idx) : null;
  t("第三: 第三の場所はお客様が書いた駅", r3?.from === "order" && JSON.stringify(r3?.stations) === JSON.stringify(["本町"]), r3);
  const w = withTierAreas(x, r, r3);
  const t2 = w.tiers.find((y) => y.rank === 2), t3 = w.tiers.find((y) => y.rank === 3);
  t("第三: 段は第一→第二→第三の順", JSON.stringify(w.tiers.map((y) => y.rank)) === "[1,2,3]", w.tiers.map((y) => y.rank));
  t("第三: 第二の段は第二の駅だけ・第三の段は第三の駅だけ", JSON.stringify(t2?.area?.stations) === JSON.stringify(["吹田"]) && JSON.stringify(t3?.area?.stations) === JSON.stringify(["本町"]) && !t3?.hold, { t2: t2?.area, t3: t3?.area });
  t("第三: 1行に「エリアの第三」", (t3?.line ?? "").includes("エリアの第三: 本町"), t3?.line);
}
{
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第二希望 吹田駅 第三希望 静かな住宅街" }, env: ON }) as ConditionTiers;
  const r3 = x.area ? areaThirdOf(explicitThirdAreaTextsOf(x), x.area, idx) : null;
  t("第三（悪い入力）: 読めない第三の場所は null（第一の場所で埋めない）", r3 === null, r3);
  const w = withTierAreas(x, run(x), r3);
  const t3 = w.tiers.find((y) => y.rank === 3);
  t("第三（悪い入力）: 読めない第三の段は探さない（hold「第三希望の場所が読めない」・場所は空）", !!t3?.hold && /第三希望の場所が読めない/.test(t3?.hold ?? "") && (t3?.area?.stations ?? []).length === 0, t3);
  t("第三（悪い入力）: 第二の段は止めない", !w.tiers.find((y) => y.rank === 2)?.hold, w.tiers.find((y) => y.rank === 2));
}
{
  // 第三希望だけ書いた人（第二が無い）: 段3の場所を付け、新しい第二の段を段3の後ろに作らない
  const x = buildConditionTiers({ form: { floor_plan: "1LDK", rent: "8万", area: "第一希望 江坂駅 第三希望 本町駅" }, env: ON }) as ConditionTiers;
  const r3 = x.area ? areaThirdOf(explicitThirdAreaTextsOf(x), x.area, idx) : null;
  const w = withTierAreas(x, null, r3);
  t("第三だけ: 段は [1,3]（第二は作らない）", JSON.stringify(w.tiers.map((y) => y.rank)) === "[1,3]" && JSON.stringify(w.tiers[1]?.area?.stations) === JSON.stringify(["本町"]), w.tiers.map((y) => ({ rank: y.rank, st: y.area?.stations })));
  // 第二の場所（沿線の駅等）を新しく作る時は第一のすぐ後（段3の前）
  const w2 = withTierAreas(x, { stations: ["梅田"], wards: [], from: "line", why: "試験" }, r3);
  t("第三だけ＋新しい第二: 第二は第一のすぐ後（[1,2,3]）", JSON.stringify(w2.tiers.map((y) => y.rank)) === "[1,2,3]" && JSON.stringify(w2.tiers[1]?.area?.stations) === JSON.stringify(["梅田"]), w2.tiers.map((y) => y.rank));
}

console.log(`area-second-tier-customer-only: ${pass} pass / ${fail} fail`);
if (fail) process.exit(1);
