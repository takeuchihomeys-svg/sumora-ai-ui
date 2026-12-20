// app/lib/__tests__/area-plan-sites.test.ts — GET ?id= の area_plan（作業員D・2026-12-08）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { areaPlanSitesOf, areaPlanStationNames, areaPlanSitesOn } from "../area-plan-sites";
import { STAGED_SWITCHES } from "../switch-stage";
const rows = [
  { token: "梅田", realpro_lines: ["大阪市高速軌道御堂筋線"], itandi_lines: ["高速電気軌道第1号線(大阪メトロ御堂筋線)"], reins_line: "大阪メトロ御堂筋線" },
  { token: "大阪", realpro_lines: ["大阪環状線"], itandi_lines: ["JR大阪環状線"], reins_line: "大阪環状線" },
  { token: "高安山", realpro_lines: ["近鉄西信貴ケーブル線"], itandi_lines: ["近鉄西信貴鋼索線(西信貴ケーブル)"], reins_line: null },
  { token: "堀江", realpro_lines: [], itandi_lines: [], reins_line: null },
];
let n = 0;
{ const p = areaPlanSitesOf("梅田・大阪・高安山", rows)!;
  assert.deepEqual(p.stations.map((s) => s.station), ["梅田", "大阪", "高安山"]);
  assert.deepEqual(p.stations[0], { station: "梅田", realpro_lines: ["大阪市高速軌道御堂筋線"], itandi_lines: ["高速電気軌道第1号線(大阪メトロ御堂筋線)"], reins_line: "大阪メトロ御堂筋線" });
  assert.deepEqual(p.realpro_lines, ["大阪市高速軌道御堂筋線", "大阪環状線", "近鉄西信貴ケーブル線"]);
  assert.deepEqual(p.reins_lines, ["大阪メトロ御堂筋線", "大阪環状線"]);
  assert.deepEqual(p.missing, { itandi: [], reins: ["高安山"] }); n++; }
assert.equal(areaPlanSitesOf("梅田・堀江", rows), null, "路線の無い語（町）が混ざれば作らない"); n++;
assert.equal(areaPlanSitesOf("大阪駅、御堂筋線（梅田乗り換えなし）の駅", rows), null, "生の言い方は作らない"); n++;
assert.equal(areaPlanSitesOf("梅田・新宿", rows), null, "表に無い駅が混ざれば作らない"); n++;
assert.deepEqual(areaPlanStationNames("梅田"), ["梅田"]); assert.equal(areaPlanStationNames("梅田、大阪"), null); n++;
assert.equal(areaPlanSitesOn({}), false); assert.equal(areaPlanSitesOn({ AREA_PLAN_SITES_API: "on" }), true); n++;
assert.ok(STAGED_SWITCHES.some((s) => s.name === "AREA_PLAN_SITES_API" && s.defaultStage.kind === "off")); n++;
const route = readFileSync(join(__dirname, "../../api/property-customers/route.ts"), "utf8");
assert.ok(route.includes("aps.areaPlanSitesOn()") && route.includes(".area_plan = plan"), "GET ?id= に差し込み"); n++;
console.log(`area-plan-sites ok ${n}`);
