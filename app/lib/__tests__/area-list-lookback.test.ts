// 実行: npx tsx app/lib/__tests__/area-list-lookback.test.ts
// 空の希望エリアを1駅で埋める時、前の通の駅の列で書く（作業員S2・2026-12-12・実物 e8154cab）
import { widenFromEarlierList, stationListOfLine, stationOfWord, areaListLookbackOn } from "../area-list-lookback";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, note: unknown = "") { if (cond) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name} ${typeof note === "string" ? note : JSON.stringify(note)}`); } }

// 実物 e8154cab（会話 37677382）のお客様の発言（新しい順・名前なし）
const E815_EARLIER = [
  "送っていただいた、千船・武庫川・神田南通・歌島橋・塚本の物件の内装写真送ってほしいです",
  "1DK〜1LDKでの間取りで探してるので1Kは少し狭いです",
  "早急にお願いします",
  "このあたりで至急探してほしいです",
  "最寄りは、阪神線で 千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川",
];

t("既定 off・=on で入る", areaListLookbackOn({}) === false && areaListLookbackOn({ AREA_LIST_LOOKBACK: "on" }) === true);
{
  const w = widenFromEarlierList("大物", null, "大物で物件はないですか？", E815_EARLIER);
  t("e8154cab: 「大物」だけ → お客様の7駅の列（書いた語のまま）", w?.value === "千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川" && w?.stations.length === 7, w);
}
t("駅の語: 「〇〇前」の省き・阪神の付いた名・駅の付いた名・大阪は駅にしない",
  stationOfWord("尼崎センタープール") === "尼崎センタープール前" && !!stationOfWord("阪神尼崎") && stationOfWord("大物駅") === "大物" && stationOfWord("大阪") === null);
t("今の希望エリアがあれば何もしない", widenFromEarlierList("大物", "千船・杭瀬", "大物で物件はないですか？", E815_EARLIER) === null);
t("狭める言い方の番では広げない（大物だけで／のみ）",
  widenFromEarlierList("大物", null, "やっぱり大物だけで探してください", E815_EARLIER) === null && widenFromEarlierList("大物", null, "大物のみでお願いします", E815_EARLIER) === null);
t("書こうとする駅が列に無ければ何もしない", widenFromEarlierList("梅田", null, "梅田はどうですか", E815_EARLIER) === null);
t("書こうとする値に駅でない語が混ざれば何もしない",
  widenFromEarlierList("大物周辺エリア", null, "", E815_EARLIER) === null && widenFromEarlierList("尼崎市", null, "", E815_EARLIER) === null);
t("物件の話の行（送った物件の駅）は列に使わない",
  stationListOfLine(E815_EARLIER[0]) === null && widenFromEarlierList("千船", null, "", [E815_EARLIER[0]]) === null);
t("列と書こうとする駅が同じ数なら何もしない", widenFromEarlierList("千船・杭瀬", null, "", ["千船・杭瀬"]) === null);
{
  const w = widenFromEarlierList("十三・塚本", null, "", ["十三、塚本、神崎川 あたりで"]);
  t("2駅の書き込みも列の一部なら列で（、や空白で並べた列も）", w?.value === "十三・塚本・神崎川", w);
}
t("駅が1つしか無い行は列にしない", stationListOfLine("十三で探しています") === null && widenFromEarlierList("十三", null, "", ["十三で探しています"]) === null);
{
  const w = widenFromEarlierList("十三", null, "", ["十三・塚本", "十三・塚本・神崎川"]);
  t("一番新しい通の列を使う", w?.value === "十三・塚本", w);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
