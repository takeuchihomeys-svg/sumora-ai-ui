// app/lib/__tests__/station-map-seed-guard.test.ts — seed-maps の station_map の上書きの守り（作業員D・2026-12-08）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guardSeedStationRows, isMarkedStationSource, type SeedStationRow } from "../station-map-seed-guard";

let n = 0;
const seed = (token: string, lines: string[], extra: Partial<SeedStationRow> = {}): SeedStationRow => ({ token, ward: null, realpro_lines: lines, itandi_lines: lines.map((l) => `i:${l}`), reins_line: lines[0] ? `r:${lines[0]}` : null, confidence: 100, source: "hardcoded", ...extra });

// 印
for (const s of ["line_stations:1208", "seed_maps:1208", "drift_fix:1208", "town:大阪市西区", "typo:鴫野", "not_station"]) { assert.ok(isMarkedStationSource(s), s); n++; }
for (const s of ["hardcoded", "unknown", "deepseek_nearby", "ai", null, undefined]) { assert.ok(!isMarkedStationSource(s), String(s)); n++; }

const existing = [
  { token: "川西能勢口", source: "line_stations:1208", realpro_lines: ["能勢電鉄妙見線"] },
  { token: "新町", source: "town:大阪市西区", realpro_lines: [] },
  { token: "難波", source: "hardcoded", realpro_lines: ["大阪市高速軌道御堂筋線", "大阪市高速軌道四つ橋線"], ward: "大阪市中央区" },
  { token: "中津", source: "hardcoded", realpro_lines: ["大阪市高速軌道御堂筋線"] },
  { token: "宝塚", source: "deepseek_nearby", realpro_lines: [] },
  { token: "尼崎", source: "hardcoded", realpro_lines: ["東海道本線"], reins_line: "東海道本線", ward: "尼崎市", itandi_lines: ["x"] },
];
const s = [
  seed("川西能勢口", ["阪急電鉄宝塚線", "能勢電鉄妙見線"]),
  seed("新町", []),
  seed("難波", ["南海電鉄南海本線"]),
  seed("中津", ["大阪市高速軌道御堂筋線", "阪急電鉄神戸線"]),
  seed("宝塚", ["福知山線", "阪急電鉄宝塚線"]),
  seed("尼崎", ["東海道本線"], { reins_line: null, itandi_lines: [] }),
  seed("新しい駅", ["桜島線"]),
];
const g = guardSeedStationRows(s, existing, {});
const tok = (t: string) => g.rows.find((r) => r.token === t);
assert.ok(!tok("川西能勢口") && g.kept.some((k) => k.token === "川西能勢口" && k.why === "mark"), "印の行は書かない"); n++;
assert.ok(!tok("新町") && g.kept.some((k) => k.token === "新町" && k.why === "mark"), "町の印も書かない"); n++;
assert.ok(!tok("難波") && g.kept.some((k) => k.token === "難波" && k.why === "drops_lines"), "コードが路線を減らす行は書かない"); n++;
assert.deepEqual(tok("中津")?.realpro_lines, ["大阪市高速軌道御堂筋線", "阪急電鉄神戸線"], "路線を足すだけなら書く"); n++;
assert.deepEqual(tok("宝塚")?.realpro_lines, ["福知山線", "阪急電鉄宝塚線"], "路線が空の行は書く"); n++;
assert.ok(tok("尼崎")?.reins_line === "東海道本線" && tok("尼崎")?.ward === "尼崎市" && tok("尼崎")?.itandi_lines[0] === "x", "空の欄で DB の値を消さない"); n++;
assert.ok(!!tok("新しい駅"), "DB に無い行は足す"); n++;
// 止める
const off = guardSeedStationRows(s, existing, { SEED_MAPS_KEEP_MARKS: "off" });
assert.ok(off.rows.length === s.length && off.kept.length === 0, "off は前の動き"); n++;

// 差し込み
const route = readFileSync(join(__dirname, "../../api/seed-maps/route.ts"), "utf8");
assert.ok(route.includes("guardSeedStationRows(seedStationRows, existingStations)") && route.includes(".upsert(stationRows"), "seed-maps に差し込み"); n++;
assert.ok(/"京阪電気鉄道交野線": \[/.test(route.slice(route.indexOf("const LINE_STATION_ORDER"))), "交野線が線の並びの表にある（無いと seed-maps が DB から消す）"); n++;
console.log(`station-map-seed-guard ok ${n}`);
