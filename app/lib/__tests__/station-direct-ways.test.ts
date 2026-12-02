// 2026-12-02 作業員L 2代目（竹内さんの決め 12/02 昼・memory 29・30）: 駅の範囲の言い方ごとの選び肢
// 実行: npx tsx app/lib/__tests__/station-direct-ways.test.ts
import assert from "node:assert/strict";
import { stationsDirectTo, stationsOneRide, stationsAround, stationsWithinStops, stationsOnLine, stationsAlongLine, anchorStationsOf } from "../station-direct";
import { adjacentStations } from "../area-want";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const has = (r: { station: string; line: string }[], st: string, line?: string) => r.some((x) => x.station === st && (!line || x.line === line));

// ① 「〇〇まで電車1本」＝乗り換え無しなら時間は問わない（15分より広い・乗り換えが要る駅は入らない）
const one = stationsOneRide("京橋"), soft = stationsDirectTo({ station: "京橋", mode: "direct" });
ok(one.length > soft.length, "1本は15分より広い");
ok(has(one, "樟葉", "京阪本線") && has(one, "長尾", "学研都市線") && has(one, "門真南", "長堀鶴見緑地線"), "1本なら京阪の樟葉・学研都市線の長尾・門真南も");
ok(!has(one, "本町") && !has(one, "江坂") && one.every((x) => x.transfers === 0), "1本でも乗り換えが要る駅は入らない");
ok(stationsDirectTo({ station: "京橋", mode: "direct" }, { maxMinutes: null }).length === one.length, "stationsDirectTo(…, {maxMinutes:null}) と同じ");

// ② 「辺り・付近・周辺」＝前後1駅（拡張の「広げて検索」と同じ幅）
for (const st of ["本町", "江坂", "鶴橋", "京橋", "天満橋"]) {
  const a = new Set(stationsAround(st).map((x) => x.station)), b = new Set(adjacentStations(st));
  ok([...b].every((s) => a.has(s)), `${st}周辺: 広げて検索の前後1駅を全部含む`);
  ok(stationsAround(st).every((x) => x.stops === 1), `${st}周辺: どれも1駅`);
}
ok(has(stationsAround("本町"), "心斎橋", "御堂筋線") && has(stationsAround("本町"), "堺筋本町", "中央線") && !has(stationsAround("本町"), "なんば"), "本町周辺＝心斎橋・堺筋本町…（2駅先のなんばは入らない）");

// ⑧ 「〇〇から3駅以内」＝乗り換え無しで前後3駅（駅の数）
const s3 = stationsDirectTo({ station: "本町", mode: "direct" }, { maxStops: 3 });
ok(s3.every((x) => (x.stops ?? 9) <= 3 && x.transfers === 0), "3駅以内・乗り換え0");
ok(has(s3, "なんば", "御堂筋線") && has(s3, "大国町", "御堂筋線") && has(s3, "梅田", "御堂筋線"), "本町から御堂筋線で3駅＝梅田・なんば・大国町");
ok(!has(s3, "動物園前", "御堂筋線"), "4駅先の動物園前は入らない");
ok(stationsDirectTo({ station: "本町", mode: "direct" }, { maxStops: 3, maxMinutes: 4 }).every((x) => (x.minutes ?? 0) <= 4), "maxMinutes と両方なら両方を満たす");
ok(stationsWithinStops("本町", 3).length === s3.length, "stationsWithinStops と同じ");
// 環状線は輪で数える（大阪の隣は福島と天満）
ok(has(stationsAround("大阪"), "天満", "大阪環状線") && has(stationsAround("大阪"), "福島", "大阪環状線"), "環状線の大阪の前後は福島と天満（輪）");
// 駅のまとまり: 梅田から数えると西梅田（四つ橋線）・北新地（JR東西線）からも数える
const u3 = stationsDirectTo({ station: "梅田", mode: "direct" }, { maxStops: 1 });
ok(has(u3, "肥後橋", "四つ橋線") && has(u3, "新福島", "JR東西線") && !has(u3, "西梅田"), "梅田の前後1駅はまとまりの駅からも・まとまりの駅は入らない");

// ③ 「〇〇線沿い」＝大阪府内のその線の駅を全部
const mido = stationsOnLine("御堂筋線");
for (const st of ["江坂", "新大阪", "梅田", "本町", "なんば", "天王寺", "なかもず"]) ok(has(mido, st), `御堂筋線沿いに ${st}`);
ok(mido.every((x) => x.minutes === null && x.transfers === 0), "線沿いは分なし・乗り換え0");
ok(!has(mido, "京橋"), "御堂筋線沿いに京橋は入らない");
ok(stationsOnLine("JR東西線").every((x) => x.pref !== "兵庫県"), "既定は大阪府内（JR東西線の尼崎は外れる）");
ok(has(stationsAlongLine("JR東西線", { prefs: [] }), "尼崎"), "府県を外せば尼崎も");
ok(stationsOnLine("京阪沿い").length > 20 && has(stationsOnLine("京阪沿い"), "樟葉"), "会社名（京阪）は京阪の線を全部");
ok(stationsOnLine("知らない線").length === 0, "読めない線は空");

// ⑤ 「ミナミ」＝なんば・心斎橋の両方（駅のまとまり）
ok(anchorStationsOf("ミナミ").join() === "なんば,心斎橋", "ミナミの起点");
const mi = stationsDirectTo({ station: "ミナミ", mode: "direct" });
ok(has(mi, "大国町", "御堂筋線") && has(mi, "西大橋", "長堀鶴見緑地線") && has(mi, "日本橋", "近鉄奈良線"), "ミナミ＝なんばからの駅と心斎橋からの駅（長堀鶴見緑地線）の両方");
ok(!has(mi, "なんば") && !has(mi, "心斎橋"), "起点の駅そのものは入らない");
ok(has(stationsAround("ミナミ"), "本町", "御堂筋線") && has(stationsAround("ミナミ"), "長堀橋") && has(stationsAround("ミナミ"), "大国町") && !has(stationsAround("ミナミ"), "四ツ橋"), "ミナミ周辺＝なんば・心斎橋それぞれの前後1駅（四ツ橋は心斎橋のまとまり＝起点の側）");
console.log(`station-direct-ways ok ${n}`);
// ⑤ 「キタ」＝梅田のまとまり（大阪・梅田・東梅田・西梅田・北新地・竹内さん 12/02 昼）
{
  let k = 0;
  const kita = stationsDirectTo({ station: "キタ", mode: "direct" }), ume = stationsDirectTo({ station: "梅田", mode: "direct" });
  assert.equal(anchorStationsOf("キタ").join(), "梅田"); k++;
  assert.equal(JSON.stringify(kita), JSON.stringify(ume), "キタ＝梅田のまとまりと同じ一覧"); k++;
  assert.ok(!["大阪", "梅田", "東梅田", "西梅田", "北新地"].some((s) => has(kita, s)), "まとまりの駅そのものは入らない"); k++;
  assert.ok(has(stationsAround("キタ"), "肥後橋", "四つ橋線") && has(stationsAround("キタ"), "中崎町", "谷町線") && has(stationsAround("キタ"), "新福島", "JR東西線"), "キタ周辺＝西梅田・東梅田・北新地からの前後1駅も"); k++;
  assert.ok(stationsOneRide("キタ").length > kita.length, "キタまで1本"); k++;
  console.log(`station-direct-ways キタ ok ${k}`);
}
