// condition-map-measure の試験（実物: search_audits 直近の4回の形・名前なし）
import assert from "node:assert/strict";
import { auditObs, areaStationReached, weakConditionLeaves, conditionMetricOf, type AuditLike } from "../condition-map-measure";
import { conditionLeafCounts } from "../condition-map";

const A = (snap: Record<string, unknown>, it: Record<string, unknown>, area_mode = "station", created_at = "2026-12-08T03:00:00Z"): AuditLike =>
  ({ site: "realpro", area_mode, created_at, customer_snapshot: snap, intended: it });
const real = [
  A({ desired_area: "堀江周辺・大国町・桜川", rent_max: 80000, walk_minutes: 7 }, { station_names: ["堀江", "大国町", "桜川"], rent_max: 80000, walk_minutes: 7 }),
  A({ desired_area: "大阪市", rent_max: 35000, floor_plan: "広さにこだわりなし（寝るだけ）" }, { station_names: ["大阪"], rent_max: 35000, floor_plan: "広さにこだわりなし（寝るだけ）" }),
  A({ desired_area: "矢田駅・長居駅", rent_max: 60000, floor_plan: "2LDK", walk_minutes: 40 }, { station_names: ["矢田", "長居"], rent_max: 60000, floor_plan: "2LDK", walk_minutes: 40 }),
];
assert.equal(areaStationReached("堀江周辺・大国町・桜川", ["堀江", "大国町", "桜川"]), true);
assert.equal(areaStationReached("大阪市", ["大阪"]), false, "市を駅として渡した＝切れ目");
assert.equal(areaStationReached("八尾市・近鉄八尾", ["近鉄八尾"]), false, "市を駅の検索に混ぜた");
assert.equal(areaStationReached("大阪市内", []), false, "駅が1つも渡っていない");
assert.equal(areaStationReached("大阪メトロ堺筋線", ["天神橋筋六丁目", "扇町"]), true, "線→駅の展開は外れにしない");
assert.equal(areaStationReached("本庄西周辺・天六・中津", ["本庄西", "天神橋筋六丁目", "中津"]), true, "略称の展開も外れにしない");
assert.equal(areaStationReached("堺筋線沿線(天神橋筋六丁目〜天下茶屋)・京橋", ["京橋"]), true, "括弧の中は見ない");
assert.equal(areaStationReached(null, ["x"]), null);

const obs = real.flatMap((a) => auditObs(a));
const counts = conditionLeafCounts(obs);
const area = counts.find((c) => c.key === "condition:match/field=area_station/stage=search/site=realpro")!;
assert.deepEqual([area.n, area.misses], [3, 1]);
assert.equal(counts.find((c) => c.key.includes("field=rent/"))?.misses, 0);
assert.ok(!obs.some((o) => o.field === "search_mode"), "決定が無ければ検索の形は数えない");

// 検索の形: 決定がその検索より前の時だけ・要確認は数えない
const ward = A({}, {}, "ward");
assert.equal(auditObs(ward, { place: "location", needs_check: false, at: "2026-12-08T01:00:00Z" }).find((o) => o.field === "search_mode")?.match, true);
assert.equal(auditObs(ward, { place: "station", needs_check: false, at: "2026-12-08T01:00:00Z" }).find((o) => o.field === "search_mode")?.match, false);
assert.equal(auditObs(ward, { place: "location", needs_check: false, at: "2026-12-09T00:00:00Z" }).some((o) => o.field === "search_mode"), false);
assert.equal(auditObs(ward, { place: "location", needs_check: true }).find((o) => o.field === "search_mode")?.match, null);

// 弱い葉・metric
assert.deepEqual(weakConditionLeaves([{ n: 12, rate: 80 }, { n: 5, rate: 10 }, { n: 20, rate: 95 }]), [{ n: 12, rate: 80 }]);
assert.equal(conditionMetricOf("condition:match/field=area_station/stage=search/site=realpro"), "condition:match:area_station:search:realpro");
assert.equal(conditionMetricOf("condition:match/field=move_in/stage=aix"), "condition:match:move_in:aix");
assert.equal(conditionMetricOf("x"), null);
console.log("condition-map-measure: ok");
