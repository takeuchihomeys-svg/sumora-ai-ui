// app/lib/__tests__/area-bike-order.test.ts
// 2026-12-11 作業員C（竹内さん 12/11「〇〇駅まで N分ぐらいで自転車で行ける距離」は自転車の距離・KB P1・実物 38ca976f）:
//   ① area-phrases の自転車の語順3つ ② 通勤の欄（電車の分）に自転車・徒歩を入れない出口（commute-mode-guard）
// 実行: npx tsx app/lib/__tests__/area-bike-order.test.ts（DB・LLM なし・全 PASS で exit 0）
import { readAreaPhrases, bikeMinutesOrderMatches, areaBikeMinutesFirstOn } from "../area-phrases";
import { guardCommuteMode, nonTrainBaseStations } from "../commute-mode-guard";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 400) : "")); }
}
const kinds = (s: string) => readAreaPhrases(s).map((h) => h.kind);
const bikeOf = (s: string) => readAreaPhrases(s).find((h) => h.kind === "bike");

console.log("■ 実物（伏せ字なしで出せる所だけ・名前なし）: ⑤「大阪駅まで20分ぐらいで自転車で行ける距離」");
{
  const real = "大阪駅まで20分ぐらいで自転車で行ける距離";
  const b = bikeOf(real);
  t("自転車として読む（電車の分にしない）", !!b && !kinds(real).includes("ride_minutes"), kinds(real));
  t("範囲は約4km（20分×0.2km）", !!b && /約4km/.test(b.why), b?.why);
  t("梅田の近く（福島・中津・天満）は入る", !!b && ["福島", "中津", "天満"].every((s) => b.stations.some((x) => x.startsWith(s))), b?.stations.slice(0, 20));
  t("遠い駅（尼崎・千里中央・甲子園口）は入らない", !!b && !["尼崎", "千里中央", "甲子園口", "伊丹"].some((s) => b.stations.some((x) => x.startsWith(s))));
}

console.log("■ 語順3つ（竹内さん・統括役の指定）");
for (const s of ["〇〇の大阪駅まで20分で自転車".replace("〇〇の", ""), "大阪駅まで自転車で20分", "自転車で大阪駅まで20分"]) {
  const b = bikeOf(s);
  t(`「${s}」→ 自転車・起点 大阪・約4km`, !!b && b.base.includes("大阪") && /約4km/.test(b.why) && !kinds(s).includes("ride_minutes"), readAreaPhrases(s).map((h) => [h.kind, h.why]));
}
console.log("■ 前からの語順は今まで通り");
t("なんば自転車で15分 → 自転車 約3km", /約3km/.test(bikeOf("なんば自転車で15分")?.why ?? ""));
t("難波まで自転車20分圏内 → 自転車", !!bikeOf("難波まで自転車20分圏内の全域"));
t("範囲の上の方（梅田まで10〜15分くらいで自転車）→ 約3km", /約3km/.test(bikeOf("梅田まで10〜15分くらいで自転車")?.why ?? ""));
console.log("■ 守り（自転車として読まない）");
t("大阪駅まで電車で20分 → 電車の分のまま", kinds("大阪駅まで電車で20分").includes("ride_minutes") && !kinds("大阪駅まで電車で20分").includes("bike"));
t("梅田まで20分、自転車置き場あり → 電車の分のまま（間に句がある）", kinds("梅田まで20分、自転車置き場あり").includes("ride_minutes") && bikeMinutesOrderMatches("梅田まで20分、自転車置き場あり").length === 0);
t("止める（AREA_BIKE_MINUTES_FIRST=off）の口", areaBikeMinutesFirstOn({}) && !areaBikeMinutesFirstOn({ AREA_BIKE_MINUTES_FIRST: "off" }));

console.log("■ 通勤の欄の出口（commute-mode-guard）");
{
  const real = "⑤【ご希望のエリア・駅名】⇒大阪駅まで20分ぐらいで自転車で行ける距離";
  t("実物: commute_station=大阪駅 は落とす（自転車）", JSON.stringify(guardCommuteMode({ commute_station: "大阪駅", commute_minutes: 20 }, real, {})) === JSON.stringify({ dropped: true, mode: "bike", station: "大阪駅" }));
  t("梅田駅（大阪駅と同じまとまりでなければ）でも鍵が違えば落とさない", guardCommuteMode({ commute_station: "難波駅", commute_minutes: 20 }, real, {}).dropped === false);
  t("電車の文（大阪駅まで電車で20分）は落とさない", guardCommuteMode({ commute_station: "大阪駅", commute_minutes: 20 }, "大阪駅まで電車で20分", {}).dropped === false);
  t("徒歩（天満駅まで歩いて15分）は落とす", guardCommuteMode({ commute_station: "天満駅", commute_minutes: 15 }, "天満駅まで歩いて15分くらい", {}).dropped === true);
  t("徒歩（天満駅まで15分ぐらい歩ける）は落とす", guardCommuteMode({ commute_station: "天満駅" }, "天満駅まで15分ぐらい歩ける所", {}).dropped === true);
  t("通勤の欄が空なら何もしない", guardCommuteMode({}, real, {}).dropped === false);
  t("止める（COMMUTE_MODE_GUARD=off）", guardCommuteMode({ commute_station: "大阪駅" }, real, { COMMUTE_MODE_GUARD: "off" }).dropped === false);
  t("起点の一覧に電車の分の駅は入らない", nonTrainBaseStations("難波まで電車で30分・梅田まで自転車で10分").every((x) => x.key !== "難波" && x.key !== "なんば"), nonTrainBaseStations("難波まで電車で30分・梅田まで自転車で10分"));
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
