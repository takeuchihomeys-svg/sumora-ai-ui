// 実行: npx tsx app/lib/__tests__/area-range-line-second.test.ts
// 「範囲＋その線ならほかの駅でも」＝範囲の駅が第一・沿線の他の駅が第二（竹内さんの答え 12/12・実物 79f97cea・AREA_RANGE_LINE_SECOND 既定 off）
import { rangeLineSecondOf, areaRangeLineSecondOn } from "../area-range-line-second";
import { buildConditionTiers } from "../condition-tiers";
import { areaSecondOf, secondAreaTextsOf } from "../area-second-tier";
import { desiredAreaStationsOf } from "../desired-area-stations";
import { buildStationTokenIndex, type StationMapRow } from "../station-token-index";
import { transitData } from "../transit-route";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${JSON.stringify(note)}`); } }

const F79 = "御堂筋線梅田～大国町までの間 御堂筋線が繋がってれば他の駅でも"; // 79f97cea のフォームの⑤
const C79 = "御堂筋線 梅田〜大国町の間（御堂筋線沿線であれば他の駅でも可）"; // 79f97cea の希望エリアの欄
const FIRST = ["梅田", "大阪", "西梅田", "北新地", "淀屋橋", "本町", "心斎橋", "なんば", "大国町"];
// 駅の表（station_map の形）: transit の全駅を確かな行で
const rows: StationMapRow[] = Object.values(transitData().lines).flat().filter((s, i, xs) => xs.indexOf(s) === i).map((s) => ({ token: s, confidence: 100, source: "hardcoded", realpro_lines: ["x線"] }));
const idx = buildStationTokenIndex(rows);
const ON = { AREA_RANGE_LINE_SECOND: "on", AREA_RANGE_FROM_TO: "on" };

t("既定 off", areaRangeLineSecondOn({}) === false && areaRangeLineSecondOn({ AREA_RANGE_LINE_SECOND: "on" }) === true);
t("off は何もしない", rangeLineSecondOf(F79, {}, {}) === null);

for (const k of Object.keys(ON)) process.env[k] = (ON as Record<string, string>)[k];
{
  const r = rangeLineSecondOf(F79);
  t("79f97cea フォーム: 第一＝梅田〜大国町の御堂筋線の駅（梅田のまとまり含む）", !!r && FIRST.every((s) => r.first.includes(s)) && r.first.length === FIRST.length, r?.first);
  t("79f97cea フォーム: 第二の線＝御堂筋線だけ（直通の北大阪急行は入れない）", !!r && r.lines.length === 1 && /御堂筋線$/.test(r.lines[0]), r?.lines);
  const r2 = rangeLineSecondOf(C79);
  t("79f97cea 欄の書き方（括弧の沿線であれば他の駅でも可）も同じ", !!r2 && r2.first.length === FIRST.length && r2.lines.length === 1, r2);
}
t("書き添えの無い範囲は当てない（梅田〜大国町）", rangeLineSecondOf("梅田〜大国町") === null);
t("範囲の無い沿線だけは当てない（御堂筋線沿線なら他の駅でも）", rangeLineSecondOf("御堂筋線沿線なら他の駅でも") === null);
t("「どこでも」は当てない（梅田から堀江ぐらいまでならどこでも＝全部第一の決まり 5922d33c）", rangeLineSecondOf("梅田から堀江ぐらいまでならどこでも") === null);
t("範囲の外に別の場所が残る物は作らない（梅田〜大国町、天王寺も 御堂筋線が繋がってれば他の駅でも）", rangeLineSecondOf("梅田〜大国町、天王寺も 御堂筋線が繋がってれば他の駅でも") === null);

// 条件の段: 第一＝範囲の駅・第二の節＝書き添え
{
  const tiers = buildConditionTiers({ form: { area: F79 }, env: { ...process.env, PROPERTY_CONDITION_TIERS: "on" } });
  t("条件の段の第一のエリア＝範囲の9駅", !!tiers?.area && FIRST.every((s) => tiers.area!.stations.includes(s)) && tiers.area!.stations.length === FIRST.length, tiers?.area?.stations);
  t("条件の段に読めない言葉（要確認）を出さない", !(tiers?.parts ?? []).some((p) => p.item === "area" && p.strength === "unsure"), tiers?.parts);
  const sec = tiers?.area ? areaSecondOf(tiers.area.raw, secondAreaTextsOf(tiers), tiers.area, idx) : null;
  t("第二＝御堂筋線の他の駅（江坂・天王寺・なかもず）・第一の駅は入らない", !!sec && ["江坂", "天王寺", "なかもず"].every((s) => sec.stations.includes(s)) && !FIRST.some((s) => sec.stations.includes(s)), sec);
  t("第二に北大阪急行（千里中央・桃山台）は入らない", !!sec && !sec.stations.includes("千里中央") && !sec.stations.includes("桃山台"), sec?.stations);
}
// 希望エリアの欄: 第一の駅だけを書く（書き添えで止まらない）
{
  const r = desiredAreaStationsOf(C79, idx, ON);
  t("希望エリアの欄に第一の駅を書く（旧は沿線の書き添えで null）", !!r && ["梅田", "淀屋橋", "本町", "大国町"].every((s) => r.stations.includes(s)) && !r.stations.includes("江坂"), r);
  const rf = desiredAreaStationsOf(F79, idx, ON);
  t("フォームの⑤の書き方（全角の～・までの間）も第一の駅を書く", !!rf && ["梅田", "本町", "大国町"].every((s) => rf.stations.includes(s)) && !rf.stations.includes("江坂"), rf);
  const off = desiredAreaStationsOf(C79, idx, { AREA_RANGE_FROM_TO: "on", AREA_RANGE_LINE_SECOND: "off" });
  delete process.env.AREA_RANGE_LINE_SECOND;
  t("off は今まで通り書かない", desiredAreaStationsOf(C79, idx, { AREA_RANGE_FROM_TO: "on" }) === null, off);
}
for (const k of Object.keys(ON)) delete process.env[k];

// 全角の「～」の範囲（f786388b「松屋町～南堀江」・AREA_RANGE_REST_NFKC 既定 off）
{
  const E = { AREA_RANGE_FROM_TO: "on" };
  t("off: 全角の～の範囲は今まで通り書けない", desiredAreaStationsOf("松屋町～南堀江", idx, E) === null);
  const r = desiredAreaStationsOf("松屋町～南堀江", idx, { ...E, AREA_RANGE_REST_NFKC: "on" });
  t("on: 全角の～も〜と同じに駅へ（松屋町・心斎橋・西長堀）", !!r && ["松屋町", "心斎橋", "西長堀"].every((s) => r.stations.includes(s)), r);
  t("on: 〜（波ダッシュ）の書き方は変わらない", JSON.stringify(desiredAreaStationsOf("梅田〜大国町", idx, { ...E, AREA_RANGE_REST_NFKC: "on" })) === JSON.stringify(desiredAreaStationsOf("梅田〜大国町", idx, E)));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
