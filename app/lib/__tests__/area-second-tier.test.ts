// app/lib/__tests__/area-second-tier.test.ts — 条件の段の第二のエリア（AREA_SECOND_TIER・竹内さんの決め 12/08 夕・案B）（作業員D・2026-12-08 夜）
//   実物（監査 scripts/audit-area-second-tier-1208.ts）の言葉をそのまま使う。第一が変わらない事も見る
import { areaSecondOf, withTierAreas, stationOnlyArea, secondAreaTextsOf, areaSecondTierOn } from "../area-second-tier";
import { buildConditionTiers, type ConditionTiers } from "../condition-tiers";
import { buildStationTokenIndex, type StationMapRow } from "../station-token-index";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const M = "大阪市高速軌道御堂筋線", C = "大阪市高速軌道中央線", SJ = "大阪市高速軌道堺筋線", S = "大阪市高速軌道千日前線", K = "近鉄難波・奈良線", HK = "阪急電鉄神戸線", JT = "JR東海道本線", HW = "阪和線";
const lines: Record<string, string[]> = {
  [M]: ["江坂", "東三国", "新大阪", "西中島南方", "中津", "梅田", "淀屋橋", "本町", "心斎橋", "なんば", "大国町", "動物園前", "天王寺"],
  [C]: ["阿波座", "本町", "堺筋本町", "谷町四丁目"],
  [SJ]: ["北浜", "堺筋本町", "長堀橋"],
  [S]: ["桜川", "なんば", "日本橋", "谷町九丁目", "鶴橋", "今里"],
  [K]: ["大阪上本町", "鶴橋", "今里", "布施"],
  [HK]: ["大阪梅田", "十三", "神崎川", "園田", "塚口"],
  [JT]: ["大阪", "新大阪", "東淀川", "吹田", "岸辺", "千里丘"],
  [HW]: ["天王寺", "堺市", "三国ヶ丘"],
};
const linesOfTok = new Map<string, string[]>();
for (const [l, st] of Object.entries(lines)) for (const s of st) linesOfTok.set(s, [...(linesOfTok.get(s) ?? []), l]);
const rows: StationMapRow[] = [...linesOfTok.entries()].map(([token, ls]) => ({ token, confidence: 100, source: "hardcoded", realpro_lines: ls }));
const idx = { ...buildStationTokenIndex(rows), lineOrder: lines };
const PROD = { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", AREA_LISTED_WITH_PHRASES: "on" };
const tiersOf = (area: string, extra?: Partial<NonNullable<Parameters<typeof buildConditionTiers>[0]["columns"]>>) => buildConditionTiers({ columns: { desired_area: area, ...(extra ?? {}) }, env: PROD }) as ConditionTiers;
const second = (area: string) => { const x = tiersOf(area); return x.area ? areaSecondOf(x.area.raw, secondAreaTextsOf(x), x.area, idx) : null; };

// ── 駅だけで書いた人: 同じ路線の前後1駅
{ const r = second("堺筋本町"); t("駅だけ: 堺筋本町 → 中央線と堺筋線の前後（本町・谷町四丁目・北浜・長堀橋）", !!r && r.from === "adjacent" && ["本町", "谷町四丁目", "北浜", "長堀橋"].every((x) => r.stations.includes(x)) && !r.stations.includes("堺筋本町"), r); }
{ const r = second("本町・堺筋本町"); t("駅だけ: 第一に書いた駅（本町）は第二に入れない", !!r && !r.stations.includes("本町") && !r.stations.includes("堺筋本町") && r.stations.includes("淀屋橋"), r); }
{ const r = second("今里駅"); t("駅だけ: 同じ名前の駅は両方の路線（今里→鶴橋・布施）", !!r && r.stations.includes("鶴橋") && r.stations.includes("布施"), r); }
// ── 作らない: 区・市・沿線・区間・行き先の言い方・どこでも
t("作らない: 区で書いた", second("北区、福島区") === null);
t("作らない: 沿線", second("御堂筋線沿線") === null);
t("作らない: 区間（梅田〜大国町）", second("梅田〜大国町") === null);
t("作らない: 車で（488ffa72）", second("梅田、新大阪まで車で10分ほどで行ける距離") === null);
t("作らない: 最悪どこでも（935fac0a）", second("桜川駅周辺がありがたいですが最悪どこでも") === null);
t("作らない: 駅と書いていない堺市（f5948377）", stationOnlyArea("大阪堺市宿院駅") === null);
t("駅だけの見分け: 太子橋今市は市の名前ではない", stationOnlyArea("だいどう豊里駅・太子橋今市") !== null);
// ── お客様が書いた順
{ const r = second("第一希望:枚方市、高槻市、交野市、第二希望:守口市、摂津市、門真市、四條畷市、大阪府以外:奈良市、生駒市、京都市以南"); t("順: 第二希望の市（397c60bc）", !!r && r.from === "order" && ["守口市", "摂津市", "門真市", "四條畷市"].every((x) => r.wards.includes(x)) && !r.wards.includes("枚方市") && !r.wards.some((x) => /奈良|生駒/.test(x)), r); }
{ const r = second("第二希望 JR千里丘駅、吹田駅"); t("順: 第二希望の駅（217a4b44）", !!r && r.stations.includes("千里丘") && r.stations.includes("吹田"), r); }
{ const r = second(" なければ、阪急 神崎川、園田、塚口"); t("順: なければ（512af5e5）・「阪急」は駅の前置き＝沿線の全部にしない", !!r && JSON.stringify([...r.stations].sort()) === JSON.stringify(["園田", "塚口", "神崎川"].sort()), r); }
{ const r = second("西中島南方（西中島南方じゃなくても可、大阪市内）"); t("順: じゃなくても可で代わりが無い（c5858448）→ 前後1駅・本人の駅は入れない", !!r && r.stations.includes("新大阪") && r.stations.includes("中津") && !r.stations.includes("西中島南方"), r); }
{ const r = second("天王寺じゃなくても御堂筋線でも可能です"); t("順: じゃなくても〜でも可（f193d13d）→ 御堂筋線・天王寺は外す", !!r && r.stations.includes("江坂") && !r.stations.includes("天王寺"), r); }
{ const x = tiersOf("御堂筋線 梅田〜大国町の間（御堂筋線沿線であれば他の駅でも可）"); const r = areaSecondOf(x.area!.raw, secondAreaTextsOf(x), x.area!, idx); t("順: 沿線であれば他の駅でも可（45282f79）→ 第一の6駅は外す", !!r && r.stations.includes("江坂") && !r.stations.includes("本町") && !r.stations.includes("梅田"), { r, first: x.area?.stations }); }
t("順: 「優先」だけは足す物が無い（e3ca9933）", second("高槻市駅周辺(阪急京都線沿線・阪急京都線沿線(高槻市駅周辺を優先)・大阪市内") === null || second("高槻市駅周辺(阪急京都線沿線・阪急京都線沿線(高槻市駅周辺を優先)・大阪市内")?.from === "order");
t("順: 「でも」だけの節は順にしない（0177e9ed）", second("大阪市内でも阪急京都線から離れたエリアだと通勤や移動が不便になるため") === null);

// ── 段の形: 第一は変わらない
{
  const x = tiersOf("堺筋本町");
  const out = withTierAreas(x, areaSecondOf(x.area!.raw, secondAreaTextsOf(x), x.area!, idx));
  const { area: a0, ...t0 } = out.tiers[0];
  t("段: 第一の段は今の段のまま（area 以外は同じ）", JSON.stringify(t0) === JSON.stringify(x.tiers[0]), { t0, x0: x.tiers[0] });
  t("段: 第一の段の area は今の area.stations・wards", JSON.stringify(a0?.stations) === JSON.stringify(x.area!.stations) && JSON.stringify(a0?.wards) === JSON.stringify(x.area!.wards) && a0?.added === null && a0?.from === "first");
  t("段: condition_tiers.area は変わらない", JSON.stringify(out.area) === JSON.stringify(x.area));
  t("段: エリアだけの第二の段を作る（rank 2・changed area・stations＝第二だけ）", out.tiers.length === 2 && out.tiers[1].rank === 2 && JSON.stringify(out.tiers[1].changed) === '["area"]' && JSON.stringify(out.tiers[1].area?.stations) === JSON.stringify(out.tiers[1].area?.added?.stations), out.tiers[1]);
  t("段: 第二の段の家賃・間取りは第一と同じ", out.tiers[1].rent_max === out.tiers[0].rent_max && JSON.stringify(out.tiers[1].floor_plans) === JSON.stringify(out.tiers[0].floor_plans));
}
{
  const x = tiersOf("堺筋本町", { floor_plan: "1DK（1Kでも可）" });
  const had2 = x.tiers.length === 2;
  const out = withTierAreas(x, areaSecondOf(x.area!.raw, secondAreaTextsOf(x), x.area!, idx));
  if (had2) t("段: 間取りも替えた第二の段は第一∪第二の場所（第一の場所の第二の間取りも探す）", out.tiers.length === 2 && out.tiers[1].changed.includes("floor_plan") && out.tiers[1].changed.includes("area") && JSON.stringify(out.tiers[1].floor_plans) === JSON.stringify(x.tiers[1].floor_plans) && (out.tiers[1].area?.added?.stations.length ?? 0) > 0 && out.tiers[1].area!.stations.length === x.area!.stations.length + out.tiers[1].area!.added!.stations.length, out.tiers[1]);
  else t("段: 間取りの第二が読めた（前提）", false, x.tiers);
}
{ const x = tiersOf("北区、福島区"); const out = withTierAreas(x, null); t("段: 第二が無い時は段を増やさず第一に area だけ", out.tiers.length === x.tiers.length && out.tiers[0].area?.from === "first"); }
// ── スイッチ
delete process.env.AREA_SECOND_TIER; delete process.env.AREA_SECOND_TIER_STAGE;
t("スイッチ: 既定 off", areaSecondTierOn({}) === false);
t("スイッチ: env on で on", areaSecondTierOn({ AREA_SECOND_TIER: "on" }) === true);

console.log(`area-second-tier: ${pass} 通過・${fail} 失敗`);
if (fail) process.exitCode = 1;
