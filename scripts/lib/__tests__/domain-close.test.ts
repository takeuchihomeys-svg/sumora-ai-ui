// 2026-11-30 作業員L（分野ごとの ⑤閉じる）
// 実行: npx tsx scripts/lib/__tests__/domain-close.test.ts
import assert from "node:assert/strict";
import { domainOfArea, domainCloseOf, domainCloseGaps, domainCloseMorningLine, DOMAIN_CLOSE_METRICS } from "../domain-close";
import { gapsFromConductorCheck } from "../gap-intake";

assert.equal(domainOfArea("統括"), "統括"); assert.equal(domainOfArea("2通"), "AIX"); assert.equal(domainOfArea("費用"), "費用"); assert.equal(domainOfArea("土台"), null);
const days = (from: number, n: number, v: (i: number) => number, nn: number | null = 100) => Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(from + i).padStart(2, "0")}`, value: v(i), n: nn }));
const series = new Map([
  [DOMAIN_CLOSE_METRICS.統括.metric, [...days(10, 7, () => 50), ...days(18, 7, () => 60)]],
  [DOMAIN_CLOSE_METRICS.費用.metric, [...days(10, 7, () => 300), ...days(18, 7, () => 310)]],
  [DOMAIN_CLOSE_METRICS.AIX.metric, days(10, 7, () => 50)],
  [DOMAIN_CLOSE_METRICS.返信.metric, [...days(10, 7, () => 60), ...days(18, 7, () => 80, 5)]],
]);
const rows = domainCloseOf([
  { itemId: 1, at: "2026-11-17T10:00:00Z", area: "統括", switchName: "X" },
  { itemId: 2, at: "2026-11-17T10:00:00Z", area: "費用", switchName: "Y" },
  { itemId: 3, at: "2026-11-17T10:00:00Z", area: "AIX", switchName: "Z" },
  { itemId: 4, at: "2026-11-17T10:00:00Z", area: "土台", switchName: "W" },
  { itemId: 5, at: "2026-11-17T10:00:00Z", area: "返信", switchName: "V" },
], series);
assert.deepEqual(rows.map((r) => [r.itemId, r.verdict]), [[1, "closed"], [2, "not_fixed"], [3, "wait"], [5, "wait"]], "上がれば閉じる・費用は上がれば直っていない・後の晩が無ければ待つ・分野の無い area は数えない・n が少ない晩は数えず待つ");
assert.equal(DOMAIN_CLOSE_METRICS.返信.metric, "growth:flex:normal_match");
const g = domainCloseGaps(rows, "2026-11-30"); assert.equal(g.length, 1); assert.equal(g[0].ledgerId, 2);
assert.equal(domainCloseMorningLine(rows), "- 分野ごとの閉じる（on にした直し 4）: 閉じた 1・直っていない 1・待つ 2");
// 統括の判断の外れの口: 場面×元ごとに数える・合った番は数えない
const cg = gapsFromConductorCheck({ turns: [{ id: 1, sceneKey: "ack", miss: "reply_not_aix", cause: "aix_turn_as_reply" }, { id: 2, sceneKey: "ack", miss: "reply_not_aix", cause: "aix_turn_as_reply" }, { id: 3, sceneKey: "ack", miss: "ok", cause: null }] }, "2026-11-30");
assert.deepEqual(cg.map((x) => [x.scene, x.cause, x.count, x.closeBy]), [["ack", "aix_turn_as_reply", 2, "rate_up"]]);
console.log("domain-close ok 4");
