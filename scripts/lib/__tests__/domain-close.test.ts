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
// 2026-12-01 作業員L（D の案）: 分野ごとに物差しを複数・2本目は同じ晩の差（held − not_held）で見る
import { domainMetricsOf, metricSeriesOf } from "../domain-close";
{
  assert.deepEqual(domainMetricsOf("関係の地図").map((m) => m.metric), ["growth:trust:promise_kept", "relation:path_match_held"]);
  assert.equal(domainMetricsOf("統括").length, 1);
  const held = domainMetricsOf("関係の地図")[1];
  const sr = new Map([["relation:path_match_held", [{ day: "2026-11-10", value: 70, n: 20 }, { day: "2026-11-11", value: 72, n: 20 }]], ["relation:path_match_not_held", [{ day: "2026-11-10", value: 60, n: 9 }]]]);
  assert.deepEqual(metricSeriesOf(held, sr), [{ day: "2026-11-10", value: 10, n: 20 }], "同じ晩の差・相手の無い晩は数えない");
  const rel = new Map([
    ["growth:trust:promise_kept", [...days(10, 7, () => 70), ...days(18, 7, () => 80)]],
    ["relation:path_match_held", [...days(10, 7, () => 70, 20), ...days(18, 7, () => 70, 20)]],
    ["relation:path_match_not_held", [...days(10, 7, () => 60, 9), ...days(18, 7, () => 60, 9)]],
  ]);
  const rr = domainCloseOf([{ itemId: 9, at: "2026-11-17T10:00:00Z", area: "関係", switchName: null }], rel);
  assert.deepEqual(rr.map((r) => [r.metric, r.verdict]), [["growth:trust:promise_kept", "closed"], ["relation:path_match_held−relation:path_match_not_held", "not_fixed"]], "1本目は閉じた・2本目（差）は動かない");
  assert.deepEqual(domainCloseGaps(rr, "2026-11-30").map((g) => g.what), ["直しの後も関係を保った番の道の一致（保てなかった番との差）が上がらない（#9）"]);
}
// 2026-12-31 作業員W2（#1625 ②・統括役の決め B2）: 分野「費用」の物差しは新しい名前（直近の勢いのままの見込み）・書き手（spend-daily の monthSpendRows を self-improve が毎朝書く）と同じ名前
import { monthPaceForecastMetric, monthSpendRows } from "../../../app/lib/spend-daily";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOMAIN_TARGETS_PROVISIONAL, domainReached } from "../completeness";
{
  assert.equal(DOMAIN_CLOSE_METRICS.費用.metric, "cost:claude_month_pace_forecast_usd");
  assert.equal(DOMAIN_CLOSE_METRICS.費用.metric, monthPaceForecastMetric("Claude"), "読み手（分野の物差し）と書き手の名前が同じ");
  assert.equal(DOMAIN_CLOSE_METRICS.費用.better, "down");
  const rows31 = monthSpendRows({ provider: "Claude", spentUsd: 191.08, forecastUsd: 278.39, paceForecastUsd: 194.39, paceDays: 3 });
  assert.deepEqual(rows31.filter((r) => r.metric === DOMAIN_CLOSE_METRICS.費用.metric).map((r) => r.value), [194.39], "今朝の本物（直近3日の勢いのまま）");
  assert.ok(rows31.some((r) => r.metric === "cost:claude_month_forecast_usd" && r.value === 278.39), "前の名前は書き続ける（区切りの平均）");
  // 完成度の目標の線（$200）: 今朝の本物は区切りの平均 278.39 なら届かない（前の読み＝弱さの上位3を埋めた）・直近の勢いのまま 194.39 なら届く
  assert.equal(DOMAIN_TARGETS_PROVISIONAL.費用.goal, 200);
  assert.deepEqual(domainReached({ 費用: 194.39 }).reached, ["費用"]);
  assert.equal(domainReached({ 費用: 278.39 }).notReached[0]?.domain, "費用");
  // 新しい名前の最初の晩: 前の7晩が無い＝閉じるは「待つ」（前の名前の値を混ぜない）
  const fresh = new Map([[DOMAIN_CLOSE_METRICS.費用.metric, days(18, 7, () => 190)]]);
  assert.deepEqual(domainCloseOf([{ itemId: 7, at: "2026-11-17T10:00:00Z", area: "費用", switchName: null }], fresh).map((r) => r.verdict), ["wait"]);
  // 配線: 朝の1枚（scripts/self-improve.ts）が monthSpendRows で書く・勢いの日の数を n に（行の頭が // の注記は見ない）
  const si = readFileSync(join(__dirname, "..", "..", "self-improve.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.ok(si.includes("for (const c of credits) spendRows.push(...sd.monthSpendRows(c));"), "朝の1枚が新しい名前を書く");
  assert.ok(si.includes("const paceN = Math.min(sd.PACE_DAYS, past.length);") && (si.match(/paceDays: paceN/g) ?? []).length === 3, "勢いを数えた日の数＝3つの会社とも");
}
console.log("domain-close ok 10");
