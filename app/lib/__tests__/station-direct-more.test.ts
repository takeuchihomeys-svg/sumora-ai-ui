// 2026-12-02 作業員L 2代目（作業員D の頼み・竹内さんの決め 12/02 夕 memory 39・40）: ⑬ 乗り換え1回以内・⑮ 環状線圏内・⑯ A と B の間
// 実行: npx tsx app/lib/__tests__/station-direct-more.test.ts
import assert from "node:assert/strict";
import { stationsWithinTransfers, stationsInsideLoop, stationsBetween, stationsDirectTo, stationsOneRide } from "../station-direct";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const has = (r: { station: string }[], s: string) => r.some((x) => x.station === s);

// ⑬ 乗り換え1回以内（時間の上限なし）
const t1 = stationsWithinTransfers("京橋", 1);
ok(has(t1, "本町") && has(t1, "江坂"), "京橋から乗り換え1回で本町・江坂（御堂筋線）");
ok(t1.every((x) => x.transfers <= 1), "乗り換えは1回まで");
ok(new Set(t1.filter((x) => x.transfers === 0).map((x) => x.station)).size === new Set(stationsOneRide("京橋").map((x) => x.station)).size, "乗り換え0の駅は「1本」と同じ");
ok(!has(t1, "京橋"), "起点は入らない");
ok(stationsWithinTransfers("京橋", 0).every((x) => x.transfers === 0), "0回なら乗り換え無しだけ");
ok(stationsWithinTransfers("ミナミ", 1).length > 0 && !has(stationsWithinTransfers("ミナミ", 1), "心斎橋"), "地名（ミナミ）も起点の両方から");

// ⑮ 環状線圏内（環状線の駅＋輪の内側の駅）
const L = stationsInsideLoop();
for (const s of ["本町", "心斎橋", "なんば", "天王寺", "京橋", "梅田", "淀屋橋", "谷町四丁目"]) ok(has(L, s), `環状線圏内に ${s}`);
for (const s of ["江坂", "新大阪", "十三", "千里中央"]) ok(!has(L, s), `環状線圏内に ${s} は入らない`);
ok(L.filter((x) => x.line === "大阪環状線").length >= 19, "環状線の駅はみな入る");

// ⑯ A と B の間（どちらにも乗り換え無しで15分以内）
const bt = stationsBetween("梅田", "京橋");
ok(has(bt, "天満") && has(bt, "大阪天満宮"), "梅田と京橋の間に天満・大阪天満宮");
ok(!has(bt, "梅田") && !has(bt, "京橋") && !has(bt, "大阪"), "起点（まとまり）は入らない");
const A = new Set(stationsDirectTo({ station: "梅田", mode: "direct" }).map((x) => x.station)), B = new Set(stationsDirectTo({ station: "京橋", mode: "direct" }).map((x) => x.station));
ok(bt.every((x) => A.has(x.station) && B.has(x.station) && (x.minutes ?? 99) <= 15), "両方の15分の一覧の積・分は遠い方で15分以内");
ok(stationsBetween("梅田", "京橋", { maxMinutes: 5 }).length < bt.length, "分を縮めると減る");
console.log(`station-direct-more ok ${n}`);
