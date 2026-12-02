// 2026-12-02 作業員L 2代目（竹内さんの頼み「京橋行きやすいエリア」を京橋まで1本の駅に分解）
// 実行: npx tsx app/lib/__tests__/station-direct.test.ts
import assert from "node:assert/strict";
import { stationsDirectTo, linesThrough, prefOfStation, displayLine, directMaxMinutesDefault } from "../station-direct";
import { reachMap } from "../osaka-area-profile";
import { customerAreaPlan } from "../area-want";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const K = { station: "京橋", mode: "direct" as const };

// 京橋: 5つの線それぞれで1本の駅が出る
const kyo = stationsDirectTo(K);
for (const line of ["大阪環状線", "JR東西線", "学研都市線", "京阪本線", "長堀鶴見緑地線"]) ok(kyo.some((x) => x.line === line), `京橋に ${line} の駅`);
ok(kyo.some((x) => x.station === "鴫野" && x.line === "学研都市線"), "鴫野（学研都市線）");
ok(kyo.some((x) => x.station === "淀屋橋" && x.line === "京阪本線"), "淀屋橋（京阪本線）");
ok(kyo.some((x) => x.station === "蒲生四丁目" && x.line === "長堀鶴見緑地線"), "蒲生四丁目（長堀鶴見緑地線）");
ok(kyo.some((x) => x.station === "北新地" && x.line === "JR東西線"), "北新地（JR東西線）");
ok(kyo.some((x) => x.station === "天満" && x.line === "大阪環状線"), "天満（大阪環状線）");
// 乗り換えが要る駅は入らない（御堂筋線だけ・谷町線だけ等）
for (const s of ["本町", "江坂", "西中島南方", "中津", "東梅田", "天神橋筋六丁目"]) ok(!kyo.some((x) => x.station === s), `京橋に ${s}（乗り換えが要る）は入らない`);
ok(!kyo.some((x) => x.line === "御堂筋線" || x.line === "谷町線"), "御堂筋線・谷町線の行は無い");
ok(kyo.every((x) => x.transfers === 0), "どれも乗り換え0");
ok(!kyo.some((x) => x.station === "京橋"), "行き先そのものは入らない");
// 上限: 既定＝竹内さんの決定 15分（10/02 ⑯・12/02 昼）・引数で変えられる・null で上限なし
ok(directMaxMinutesDefault() === 15 && kyo.every((x) => (x.minutes ?? 0) <= 15), "既定は15分まで");
const k10 = stationsDirectTo(K, { maxMinutes: 10 });
ok(k10.length < kyo.length && k10.every((x) => (x.minutes ?? 0) <= 10), "10分にすると減る");
ok(stationsDirectTo({ ...K, maxMinutes: 10 }).length === k10.length, "anchor の maxMinutes が先");
const kAll = stationsDirectTo(K, { maxMinutes: null });
ok(kAll.length > kyo.length && kAll.some((x) => x.station === "三ノ宮"), "上限なしなら直通の JR神戸線の三ノ宮も1本");
// 府県で絞る（分からない駅は残す）
const kOsaka = stationsDirectTo(K, { maxMinutes: null, prefs: ["大阪府"] });
ok(!kOsaka.some((x) => x.pref === "兵庫県") && kOsaka.some((x) => x.station === "鴫野"), "大阪府だけにすると兵庫県の駅が外れる");
ok(prefOfStation("三ノ宮") === "兵庫県" && prefOfStation("鴫野") === "大阪府", "府県の読み");
// 同じ駅が複数の線で1本なら線ごとに別の行（玉造＝環状線と長堀鶴見緑地線）
ok(kyo.filter((x) => x.station === "玉造").map((x) => x.line).sort().join() === "大阪環状線,長堀鶴見緑地線", "玉造は2行");
ok(linesThrough(K).includes("京阪本線"), "線の一覧");
ok(displayLine("京阪電気鉄道京阪線") === "京阪本線", "線の名前の直し");

// 梅田: まとまり（大阪・西梅田・北新地）のどこに着いてもよい・御堂筋線の駅が出る・まとまりの駅は入らない
const ume = stationsDirectTo({ station: "梅田", mode: "direct" });
ok(ume.some((x) => x.line === "御堂筋線" && x.station === "淀屋橋"), "梅田に御堂筋線の淀屋橋");
ok(ume.some((x) => x.line === "阪急宝塚線") && ume.some((x) => x.line === "JR東西線"), "梅田に阪急・JR東西線");
ok(!ume.some((x) => ["大阪", "西梅田", "北新地", "東梅田"].includes(x.station)), "梅田のまとまりの駅は入らない");
// 難波: 御堂筋線・南海・近鉄
const nan = stationsDirectTo({ station: "難波", mode: "direct" });
ok(nan.some((x) => x.line === "御堂筋線") && nan.some((x) => /南海/.test(x.line)) && nan.some((x) => /近鉄/.test(x.line)), "難波に御堂筋線・南海・近鉄");
ok(!nan.some((x) => x.station === "京橋"), "難波から京橋は乗り換えが要る（入らない）");
// 知らない行き先は空
ok(stationsDirectTo({ station: "存在しない駅", mode: "direct" }).length === 0, "知らない行き先は空");
// ── 10/02 の reachMap と1つの計算（答えが 12/02 の前と同じ） ──
const fx = (f: string) => JSON.parse(readFileSync(join(__dirname, "fixtures", f), "utf8")) as Record<string, string>;
const snap = fx("reach-map-1202.json");
for (const [k, v] of Object.entries(snap)) {
  const [a, m, t] = k.split("|");
  const now = [...reachMap(a, Number(m), Number(t))].sort((x, y) => x[0].localeCompare(y[0])).map(([st, mi]) => `${st}:${mi}`).join(",");
  ok(now === v, `reachMap(${k}) は 12/02 の前と同じ`);
}
const plans = fx("area-plan-1202.json");
for (const [k, v] of Object.entries(plans)) { const [a, f] = k.split("|"); ok(JSON.stringify(customerAreaPlan(a === "null" ? null : a, f === "null" ? null : f)) === v, `customerAreaPlan(${k}) は 12/02 の前と同じ`); }
// 駅の集まりは reachMap(行き先, 15, 0) と同じ（まとまりの駅を除く）
for (const a of ["京橋", "梅田", "難波", "心斎橋", "新今宮"]) {
  const r = reachMap(a, 15, 0), sd = new Set(stationsDirectTo({ station: a, mode: "direct" }).map((x) => x.station));
  ok([...r.entries()].filter(([, mi]) => mi > 0 || !r.has(a)).every(([st, mi]) => mi === 0 || sd.has(st)) && [...sd].every((st) => r.has(st)), `${a}: 駅の集まりが reachMap と同じ`);
}
console.log(`station-direct ok ${n}`);
