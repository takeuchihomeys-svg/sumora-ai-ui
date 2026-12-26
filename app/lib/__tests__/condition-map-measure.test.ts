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

// 2026-12-27 作業員W1: 拡張がわざと変えた値（広げての上乗せ・リアプロの選択肢への切り上げ・間取りの文の形・メモの上書き）は外れにしない（値は作り物）
{
  const W = (snap: Record<string, unknown>, it: Record<string, unknown>) => auditObs(A(snap, it, "ward"));
  const m = (o: ReturnType<typeof auditObs>, f: string) => o.find((x) => x.field === f);
  // 広げての回: 家賃 10万以下 +5,000円・それ以上 +10,000円・築 +5年（chrome-extension/wide-rent.js・resolution-core.js ⑧ と同じ算術）
  assert.equal(m(W({ rent_max: 85000 }, { rent_max: 90000, is_wide: true }), "rent")?.match, true, "広げての +5,000円");
  assert.equal(m(W({ rent_max: 120000 }, { rent_max: 130000, is_wide: true }), "rent")?.match, true, "広げての +10,000円");
  assert.equal(m(W({ rent_max: 115000 }, { rent_max: 125000, is_wide: true }), "rent")?.match, true, "広げての +10,000円（12.5万は選択肢に無く 13万に切り上げて入る）");
  assert.equal(m(W({ building_age: 15 }, { building_age: 20, is_wide: true }), "building_age")?.match, true, "広げての築 +5年");
  // リアプロの選択肢への切り上げ（読み戻しが無い記録）
  assert.equal(m(W({ rent_max: 115000 }, { rent_max: 115000, is_wide: false }), "rent")?.match, true, "11.5万は 12万の選択肢で入る＝同じ");
  // 本当に狭い（欲しい物件が漏れる）
  const low = m(W({ rent_max: 90000 }, { rent_max: 80000, is_wide: false }), "rent");
  assert.deepEqual([low?.match, low?.narrow], [false, true], "家賃の上限が登録より低い＝狭い");
  // 間取り: 要約の文の形から間取りの札だけ取り出して比べる
  assert.equal(m(W({ floor_plan: "1LDK以上" }, { floor_plan: "1LDK" }), "floor_plan")?.match, true, "「以上」の書き方");
  assert.equal(m(W({ floor_plan: "2LDK-3LDK" }, { floor_plan: "2LDK、3LDK" }), "floor_plan")?.match, true, "範囲の書き方");
  assert.equal(m(W({ floor_plan: "1K(7畳)以上" }, { floor_plan: "1K" }), "floor_plan")?.match, true, "括弧の書き足し");
  const lk = m(W({ floor_plan: "1LDK" }, { floor_plan: "1K" }), "floor_plan");
  assert.deepEqual([lk?.match, lk?.narrow], [false, true], "1LDK の客を 1K で探した＝欠け（狭い）");
  assert.equal(m(W({ floor_plan: "バストイレ別" }, { floor_plan: "2LDK" }), "floor_plan")?.match, null, "要約に間取りの札が無い＝比べない");
  // メモの上書き（_search_override）で変えた項目は比べない
  assert.equal(m(W({ rent_max: 90000, _search_override: { rent_max: 70000 } }, { rent_max: 70000 }), "rent")?.match, null, "上書きの回の家賃は比べない");
  // 外れの時だけ向きを付ける（一致・比べない時は付けない）
  assert.ok(W({ rent_max: 85000 }, { rent_max: 90000, is_wide: true }).every((o) => o.narrow === undefined));
}

// 弱い葉・metric
assert.deepEqual(weakConditionLeaves([{ n: 12, rate: 80 }, { n: 5, rate: 10 }, { n: 20, rate: 95 }]), [{ n: 12, rate: 80 }]);
assert.equal(conditionMetricOf("condition:match/field=area_station/stage=search/site=realpro"), "condition:match:area_station:search:realpro");
assert.equal(conditionMetricOf("condition:match/field=move_in/stage=aix"), "condition:match:move_in:aix");
assert.equal(conditionMetricOf("x"), null);
console.log("condition-map-measure: ok");
