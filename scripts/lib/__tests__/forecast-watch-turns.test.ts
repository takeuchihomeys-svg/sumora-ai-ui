// scripts/lib/__tests__/forecast-watch-turns.test.ts — 見込みの物差しを見張りの番に・細い見込みを pending から外す（2026-12-24 W1・台帳 #1591・統括役の決め 3）
//   実行: npx tsx scripts/lib/__tests__/forecast-watch-turns.test.ts（DB なし・作った値だけ）
import assert from "node:assert/strict";
import { watchRateOf, pooledSePt, watchWindowVerdict, isThinForecast, thinSweepOf, thinNoteOf, forecastHealthOf, thinStreakOf, THIN_NOTE, WATCH_FORECAST_METRIC, type WatchTurnLite, type ForecastLite } from "../forecast-watch-turns";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const DAY = 86_400_000;
const START = Date.parse("2026-12-10T03:00:00Z");
/** [from, from+days) に n 番（うち match 番が一致）を等間隔に置く */
const turnsIn = (fromMs: number, days: number, n: number, match: number): WatchTurnLite[] => Array.from({ length: n }, (_, i) => ({ at: fromMs + Math.floor(((i + 0.5) * days * DAY) / n), match: i < match }));

t("一致の数え: 窓の中だけ・小数1桁・0番は null", () => {
  const ts = [...turnsIn(START, 7, 126, 63), ...turnsIn(START + 7 * DAY, 7, 10, 10)];
  assert.deepEqual(watchRateOf(ts, START, START + 7 * DAY), { n: 126, match: 63, value: 50 });
  assert.equal(watchRateOf(ts, START - 7 * DAY, START).value, null);
  assert.equal(watchRateOf([{ at: START, match: true }, { at: START, match: false }, { at: START, match: false }], START, START + 1).value, 33.3);
});
t("差の標準誤差は合わせた一致率で（126番ずつ・5割＝6.3pt）", () => {
  assert.equal(Math.round(pooledSePt({ n: 126, match: 63 }, { n: 126, match: 63 })! * 10) / 10, 6.3);
  assert.equal(pooledSePt({ n: 0, match: 0 }, { n: 10, match: 5 }), null);
});
// 前の7日 126番 60% → 後ろの7日 126番
const before = turnsIn(START - 7 * DAY, 7, 126, 76); // 60.3%
t("7日目: 少し下がっただけ（−5pt）は幅の中（線は max(2pt, 2.5×SE 6.2)＝15.5pt）", () => {
  const r = watchWindowVerdict([...before, ...turnsIn(START, 7, 126, 70)], START, 7);
  assert.equal(r.verdict, "in"); assert.equal(r.n, 126); assert.equal(r.beforeN, 126);
  assert.ok(r.low! < r.before! - 15 && r.low! > r.before! - 16, `low ${r.low}`);
  assert.equal(r.high, Number.POSITIVE_INFINITY);
});
t("7日目: 大きく下がれば below（60%→40%）", () => {
  const r = watchWindowVerdict([...before, ...turnsIn(START, 7, 126, 50)], START, 7);
  assert.equal(r.verdict, "below"); assert.equal(r.value, 39.7);
});
t("14日目は 8〜14日目の7日で見る（入ってからの最初の7日は混ぜない）", () => {
  const r = watchWindowVerdict([...before, ...turnsIn(START, 7, 126, 20), ...turnsIn(START + 7 * DAY, 7, 126, 76)], START, 14);
  assert.equal(r.verdict, "in"); assert.equal(r.value, 60.3); assert.equal(r.n, 126);
});
t("後ろが MIN_N 未満なら保留・前の7日に番が無ければ保留", () => {
  assert.equal(watchWindowVerdict([...before, ...turnsIn(START, 7, 4, 0)], START, 7).verdict, "pending");
  const r = watchWindowVerdict(turnsIn(START, 7, 126, 10), START, 7);
  assert.equal(r.verdict, "pending"); assert.match(r.note, /前の7日に見張りの番が無い/);
});
t("人が書いた幅はその幅で見る（上に外れも出る）", () => {
  const r = watchWindowVerdict([...before, ...turnsIn(START, 7, 126, 120)], START, 7, { low: 55, high: 70 });
  assert.equal(r.verdict, "above"); assert.equal(r.low, 55); assert.equal(r.high, 70);
});
// 細い見込みを pending から外す
const NOW = Date.parse("2026-12-25T21:30:00Z"); // JST 12/26 06:30（朝の1枚）
const item = (o: Partial<ForecastLite>): ForecastLite => ({ forecast_metric: "core:conductor_aix", forecast_verdict: "pending", forecast_gap_note: null, forecast_start_at: new Date(NOW - 10 * DAY).toISOString(), forecast_window_days: 7, forecast_checks: [{ day: 7, value: 100, n: 4, verdict: "pending" }], ...o });
t("core:conductor_aix の pending は窓（7日）を過ぎたら外す・窓の中は外さない", () => {
  const a = thinSweepOf(item({}), NOW);
  assert.equal(a.thin, true); assert.match((a as { reason: string }).reason, /判定に使わない物差し・最後の n 4/);
  assert.equal(thinSweepOf(item({ forecast_start_at: new Date(NOW - 6 * DAY).toISOString() }), NOW).thin, false);
  assert.equal(thinSweepOf(item({ forecast_checks: [] }), NOW).thin, true, "突き合わせの前でも窓を過ぎた core:conductor_aix は外す（もう判定に使わない）");
});
t("pending でない物（in・below・NULL）は外さない", () => {
  for (const v of ["in", "below", "above", null]) assert.equal(thinSweepOf(item({ forecast_verdict: v }), NOW).thin, false, String(v));
});
t("ほかの物差しは14日の突き合わせの頃を過ぎ、最後の n が MIN_N 未満の時だけ外す", () => {
  const rm = (o: Partial<ForecastLite>) => item({ forecast_metric: "reply_match", ...o });
  assert.equal(thinSweepOf(rm({}), NOW).thin, false, "10日目＝14日の突き合わせがまだ来る");
  assert.equal(thinSweepOf(rm({ forecast_start_at: new Date(NOW - 15 * DAY).toISOString(), forecast_checks: [{ day: 7, value: 80, n: 3, verdict: "pending" }, { day: 14, value: 75, n: 4, verdict: "pending" }] }), NOW).thin, true);
  assert.equal(thinSweepOf(rm({ forecast_start_at: new Date(NOW - 15 * DAY).toISOString(), forecast_checks: [{ day: 14, value: null, n: 12, verdict: "pending" }] }), NOW).thin, false, "n が足りるのに保留＝本当の保留（外さない）");
  assert.equal(thinSweepOf(rm({ forecast_start_at: new Date(NOW - 15 * DAY).toISOString(), forecast_checks: [] }), NOW).thin, false, "突き合わせが一度も無い物は外さない");
  assert.equal(thinSweepOf(rm({ forecast_start_at: null }), NOW).thin, false, "本番に入った時が分からない物は外さない");
});
t("外した注: 頭は THIN_NOTE・日付・前の注は後ろに残す・見分けは verdict NULL と注の頭", () => {
  const note = thinNoteOf("理由", NOW, "前の注");
  assert.ok(note.startsWith(`${THIN_NOTE}: 理由・12/26 に pending から外した`)); assert.ok(note.endsWith("／前の注: 前の注"));
  assert.equal(isThinForecast({ forecast_verdict: null, forecast_gap_note: note }), true);
  assert.equal(isThinForecast({ forecast_verdict: "pending", forecast_gap_note: note }), false);
  assert.equal(isThinForecast({ forecast_verdict: null, forecast_gap_note: "材料が届いていない" }), false);
});
t("流れの点検の数: 窓を過ぎた物（細い物を除く）・そのうち pending・細い物は別に", () => {
  const thinNote = thinNoteOf("x", NOW);
  const items: ForecastLite[] = [
    item({}), item({ forecast_verdict: "in" }), item({ forecast_verdict: "below" }),
    item({ forecast_verdict: null, forecast_gap_note: thinNote }), item({ forecast_verdict: null, forecast_gap_note: thinNote }),
    item({ forecast_start_at: new Date(NOW - 3 * DAY).toISOString() }), // 窓の中
    item({ forecast_metric: null }),
    item({ forecast_metric: WATCH_FORECAST_METRIC, forecast_start_at: null, done_at: new Date(NOW - 9 * DAY).toISOString() }), // 始まりは done_at
  ];
  assert.deepEqual(forecastHealthOf(items, NOW), { past: 4, pendingPast: 2, thin: 2 });
});
t("物差しの n が7日続けて MIN_N 未満: 日が飛ぶ・7日に足りない時は続けてにしない", () => {
  const days = (ns: Array<number | null>, from = 25) => ns.map((n, i) => ({ day: `2026-12-${String(from - i).padStart(2, "0")}`, n }));
  assert.equal(thinStreakOf(days([4, 4, 3, 2, 4, 4, 3]), 5).streak, true);
  assert.equal(thinStreakOf(days([4, 4, 3, 2, 4, 6, 3]), 5).streak, false, "1日でも MIN_N 以上なら続けてでない");
  assert.equal(thinStreakOf(days([4, 4, 3, 2, 4, 4]), 5).streak, false, "6日分しかない");
  assert.equal(thinStreakOf([...days([4, 4, 3]), ...days([2, 4, 4, 3], 21)], 5).streak, false, "12/22 の行が無い（日が飛ぶ）");
  assert.equal(thinStreakOf(days([126, 120, 4, 4, 4, 4, 4, 4]), 5).streak, false, "新しい7日に n の多い日がある");
  assert.equal(thinStreakOf([...days([4, 4, 4, 4, 4, 4, 4]), { day: "2026-12-25", n: 99 }], 5).streak, true, "同じ日の2行目は読まない（先の行）");
});
console.log(`forecast-watch-turns ok ${ok}`);
