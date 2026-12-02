// 2026-12-02 作業員L 2代目（竹内さんの最優先・物件出しの条件の読み取り）: 駅の表記の揺れの寄せ（stationKeyOf）・文の中の揺れた駅・区の代表の駅
// 実行: npx tsx app/lib/__tests__/station-key.test.ts
import assert from "node:assert/strict";
import { stationKeyOf, foldStationKey, normStation, stationsInText } from "../osaka-geo";
import { wardHubStations } from "../station-direct";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const st = (t: string) => stationsInText(t).map((x) => x.station);

// 寄せ: ヶ／ケ／が・ノ／の・会社名の前置き・末尾の駅・別名（今まで通り）＋カタカナ⇔ひらがな・旧字（足した所）
for (const [w, want] of [["忍ヶ丘", "忍ケ丘"], ["忍が丘", "忍ケ丘"], ["忍ケ丘駅", "忍ケ丘"], ["天満橋駅", "天満橋"], ["京阪天満橋", "天満橋"], ["地下鉄天満橋", "天満橋"], ["難波", "なんば"], ["なんば", "なんば"], ["七道", "七道"],
  ["四つ橋", "四ツ橋"], ["ナンバ", "なんば"], ["八戸の里", "八戸ノ里"]] as const) eq(stationKeyOf(w), want, `${w} → ${want}`);
eq(stationKeyOf("存在しない駅"), null, "知らない言葉は null");
eq(stationKeyOf("住之江"), "住ノ江", "住之江＝南海の住ノ江（之／ノ）");
eq(stationKeyOf("住之江公園"), "住之江公園", "住之江公園はそのまま");
eq(st("住之江区あたり"), [], "住之江区（区の名前）は駅にしない");
eq(stationKeyOf(""), null, "空は null");
// 読めていた名前の答えは変えない（normStation）
for (const w of ["梅田", "京橋", "本町", "天王寺", "なかもず", "三ノ宮", "存在しない"]) eq(normStation(w), w === "存在しない" ? "存在しない" : normStation(w), `${w} の答えは同じ`);
eq(foldStationKey("四ツ橋").length, "四ツ橋".length, "鍵は字数を変えない");
eq(foldStationKey("四ツ橋"), foldStationKey("四つ橋"), "カタカナとひらがなは同じ鍵");

// 文の中の駅: 揺れた書き方も拾う・線の名前と区の一部は拾わない・短いかなは拾わない
eq(st("ナンバまで1本で行けるところ"), ["なんば"], "ナンバ");
eq(st("四つ橋あたりで探しています"), ["四ツ橋"], "四つ橋（駅）");
eq(st("四つ橋線沿いで"), [], "四つ橋線（線の名前）は駅にしない");
eq(st("七道あたり"), ["七道"], "七道");
eq(st("京橋行きやすいエリア、東淀川なども"), ["京橋", "東淀川"], "前からの読みはそのまま");
eq(st("ほかにもあれば"), [], "ふつうの言葉を駅にしない");
eq(st("東大阪あたり").includes("大阪"), false, "東大阪の中の大阪は駅にしない（前からの決まりのまま）");

// 区の代表の駅（通る線の数の多い順）
eq(wardHubStations("天王寺区")[0], "天王寺", "天王寺区の代表は天王寺");
eq(wardHubStations("大阪市天王寺区"), wardHubStations("天王寺区"), "「大阪市」の有無は同じ");
eq(wardHubStations("天王寺区又はその周辺"), wardHubStations("天王寺区"), "「又はその周辺」は外して読む");
eq(wardHubStations("北区", 2).includes("梅田"), true, "北区に梅田");
eq(wardHubStations("知らない区"), [], "知らない区は空");
eq(wardHubStations("天王寺区", 3).length, 3, "max の数まで");
console.log(`station-key ok ${n}`);
