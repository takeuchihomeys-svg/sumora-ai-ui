// app/lib/__tests__/area-phrases-more.test.ts
// 2026-12-05 作業員D: エリアの言い方の足し分（AREA_PLAN_MORE_FORMS・既定 off）。C の正解の束 area-phrase-gold-1205 の残り11件の型と竹内さんの答え Q1〜Q9。
//   off の時は今までと1字も変わらない（readAreaPhrases の結果が同じ）ことも固定する。
import { readAreaPhrases } from "../area-phrases";
import { inOsaka, stationsBetweenOnLine, dropSplitNeighbors, stationsOfWardWide, WALK_KM_PER_MIN } from "../area-phrases-more";
import { stationsOfWard, wardOfStation } from "../osaka-geo";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info).slice(0, 400) : "")); }
}
const stOf = (text: string) => [...new Set(readAreaPhrases(text).flatMap((h) => h.stations))];
const has = (xs: string[], ys: string[]) => ys.every((y) => xs.includes(y));
const none = (xs: string[], ys: string[]) => ys.every((y) => !xs.includes(y));

const CASES = [
  "地下鉄で梅田難波電車20分圏内", "阪急京都線沿線で探していただきたい（特に高槻市駅周辺）", "学研都市線付近", "南海本線(湊～高石)周辺",
  "御堂筋線梅田～大国町までの間", "今里駅周辺", "港区から車で30分ぐらいの距離ならどこでも", "芦原橋、天王寺の間らへんで探す",
  "ミナミから徒歩20分圏内", "オタロードから約1km圏内", "長堀鶴見緑地線か中央線沿線", "江坂付近で探しています",
];

console.log("■ off は今まで通り（同じ結果）");
const prev = process.env.AREA_PLAN_MORE_FORMS;
delete process.env.AREA_PLAN_MORE_FORMS;
const offOut = CASES.map((c) => JSON.stringify(readAreaPhrases(c)));
t("off: 今里駅周辺は布施を含む（今まで通り）", stOf("今里駅周辺").includes("布施"));
t("off: 学研都市線付近は読まない（今まで通り）", stOf("学研都市線付近").length === 0);

process.env.AREA_PLAN_MORE_FORMS = "on";
console.log("■ on: 正解の束の型");
t("Q2 地下鉄で梅田難波20分＝地下鉄の駅だけ", has(stOf(CASES[0]), ["梅田", "なんば", "心斎橋", "本町", "大国町", "中津"]) && none(stOf(CASES[0]), ["塚本", "福島", "和歌山"]));
t("線沿いは大阪府内だけ（阪急京都線に京都の駅を入れない）", has(stOf(CASES[1]), ["十三", "南方", "淡路", "上新庄", "茨木市", "高槻市", "富田"]) && none(stOf(CASES[1]), ["京都河原町", "烏丸", "大山崎"]));
t("Q3 学研都市線付近＝線沿い", has(stOf(CASES[2]), ["京橋", "放出", "鴫野", "住道", "四条畷", "忍ケ丘"]));
t("区間 南海本線(湊～高石)", has(stOf(CASES[3]), ["湊", "石津川", "諏訪ノ森", "浜寺公園", "羽衣", "高石"]) && none(stOf(CASES[3]), ["なんば", "岸和田"]));
t("区間 御堂筋線梅田～大国町までの間", has(stOf(CASES[4]), ["梅田", "淀屋橋", "本町", "心斎橋", "なんば", "大国町"]) && none(stOf(CASES[4]), ["中津", "動物園前", "天王寺"]));
// 2026-12-08 夕（統括役・同名駅は両方の路線の前後1駅・AREA_SPLIT_NAME_BOTH 既定 on）: 今里駅周辺は近鉄側の布施も入れる。地下鉄の今里と書いた時だけ外す
t("今里駅周辺は地下鉄と近鉄の両方の隣（布施も）", has(stOf(CASES[5]), ["今里", "鶴橋", "新深江", "緑橋", "布施"]));
t("地下鉄今里と書いた時は近鉄側の布施を外す", has(stOf("地下鉄今里駅周辺"), ["今里", "鶴橋", "新深江", "緑橋"]) && none(stOf("地下鉄今里駅周辺"), ["布施"]));
{ const prev = process.env.AREA_SPLIT_NAME_BOTH; process.env.AREA_SPLIT_NAME_BOTH = "off";
  t("AREA_SPLIT_NAME_BOTH=off は前の形（布施を外す・正解の束 ap12）", none(stOf(CASES[5]), ["布施"]));
  t("off: 別の駅の側の隣だけ外す", JSON.stringify(dropSplitNeighbors(["今里"], ["今里", "鶴橋", "布施"], "今里周辺")) === JSON.stringify(["今里", "鶴橋"]));
  if (prev === undefined) delete process.env.AREA_SPLIT_NAME_BOTH; else process.env.AREA_SPLIT_NAME_BOTH = prev; }
t("近鉄今里と書いた時は外さない", stOf("近鉄今里駅周辺").includes("布施"));
const car = readAreaPhrases(CASES[6]).flatMap((h) => h.wards);
t("区から車30分＝区の一覧", has(car, ["大阪市港区", "大阪市西区", "大阪市大正区", "大阪市此花区", "大阪市浪速区", "大阪市中央区"]));
t("芦原橋、天王寺の間＝環状線の短い方", has(stOf(CASES[7]), ["芦原橋", "今宮", "新今宮", "天王寺"]) && none(stOf(CASES[7]), ["梅田", "京橋"]));
t("Q7 ミナミから徒歩20分＝1.6km", has(stOf(CASES[8]), ["なんば", "心斎橋", "日本橋", "長堀橋", "四ツ橋", "大国町"]) && none(stOf(CASES[8]), ["梅田", "天王寺"]) && WALK_KM_PER_MIN === 0.08);
t("Q8 オタロードから1km＝両端の駅を起点", has(stOf(CASES[9]), ["日本橋", "恵美須町", "なんば"]) && none(stOf(CASES[9]), ["梅田"]));
t("線沿いの前からの正解は崩れない（長堀鶴見緑地線か中央線）", has(stOf(CASES[10]), ["大正", "心斎橋", "京橋", "門真南", "本町", "森ノ宮", "長田", "弁天町"]));
t("周辺の前からの正解は崩れない（江坂付近）", has(stOf(CASES[11]), ["江坂", "東三国", "緑地公園"]));

console.log("■ 部品");
t("大阪府の判定（区の表に無い駅も）", inOsaka("長田") && inOsaka("四条畷") && inOsaka("樟葉") && inOsaka("島本") && !inOsaka("大山崎") && !inOsaka("京都河原町") && !inOsaka("六甲"));
t("同じ線の上の間（輪の短い方）", JSON.stringify(stationsBetweenOnLine("天王寺", "芦原橋")) === JSON.stringify(["天王寺", "新今宮", "今宮", "芦原橋"]), stationsBetweenOnLine("天王寺", "芦原橋"));
t("共通の線が無ければ空", stationsBetweenOnLine("江坂", "高石").length === 0);
t("地下鉄今里と書いた時だけ別の駅の側の隣を外す", JSON.stringify(dropSplitNeighbors(["今里"], ["今里", "鶴橋", "布施"], "地下鉄今里周辺")) === JSON.stringify(["今里", "鶴橋"]) && dropSplitNeighbors(["今里"], ["今里", "鶴橋", "布施"], "今里周辺").includes("布施"));
t("区の表に無い駅も区・市から引ける", has(stationsOfWardWide("東大阪市", stationsOfWard, wardOfStation), ["長田"]) && has(stationsOfWardWide("寝屋川市", stationsOfWard, wardOfStation), ["寝屋川市", "香里園"]));

if (prev === undefined) delete process.env.AREA_PLAN_MORE_FORMS; else process.env.AREA_PLAN_MORE_FORMS = prev;
console.log("■ off に戻すと同じ結果");
t("off の結果は on の前と1字も同じ", JSON.stringify(CASES.map((c) => JSON.stringify(readAreaPhrases(c)))) === JSON.stringify(offOut));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
