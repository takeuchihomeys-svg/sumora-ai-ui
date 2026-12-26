// scripts/lib/__tests__/owner-window-ahead.test.ts — 竹内さんとの一致の窓が細る前の見張り（台帳 #1835 ③・純関数）
//   実行: npx tsx scripts/lib/__tests__/owner-window-ahead.test.ts
//   本番の数（12/26 17時台に読んだ quality_daily reply_match・scope takeuchi の日ごとの n と reply_match_28d）をそのまま使う
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  windowCutOf, windowFromOf, solveFlowOf, solveReadyOf, ownerWindowAheadVerdict,
  WINDOW_SPAN_DAYS, WINDOW_MIN_N, WINDOW_AHEAD_DAYS, SOLVE_FRESH_H, SOLVE_NIGHT_GAP_DAYS, type OwnerWindowFact, type SolveFlowFact, type WindowDayN,
} from "../owner-window-ahead";
import { COMPLETION_WINDOW_DAYS, COMPLETION_MIN_N, replyCompletionFrom, replyCompletionOf } from "../owner-model-metrics";
import { SOLVE_STALE_H } from "../full-record-solve";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const H = 3_600_000;

// 本番の quality_daily（reply_match・takeuchi）12/25〜11/18 の日ごとの n と値（n 0 の日は値 null）
const PROD: Array<{ day: string; value: number | null; n: number }> = [
  ["2026-12-25", null, 0], ["2026-12-24", null, 0], ["2026-12-23", null, 0], ["2026-12-22", null, 0], ["2026-12-21", null, 0],
  ["2026-12-20", 80, 5], ["2026-12-19", 71.4, 7], ["2026-12-18", null, 0], ["2026-12-17", 100, 4], ["2026-12-16", 0, 1],
  ["2026-12-15", null, 0], ["2026-12-14", null, 0], ["2026-12-13", null, 0], ["2026-12-12", 100, 2], ["2026-12-11", 100, 1],
  ["2026-12-10", 53.8, 13], ["2026-12-09", 0, 1], ["2026-12-08", 50, 2], ["2026-12-07", 75, 4], ["2026-12-06", 50, 2],
  ["2026-12-05", 100, 1], ["2026-12-04", 100, 1], ["2026-12-03", null, 0], ["2026-12-02", 100, 1], ["2026-12-01", 100, 2],
  ["2026-11-30", null, 0], ["2026-11-29", 100, 4], ["2026-11-28", null, 0], ["2026-11-27", 0, 1], ["2026-11-26", null, 0],
  ["2026-11-25", 0, 1], ["2026-11-24", 100, 2], ["2026-11-23", null, 0], ["2026-11-22", 0, 1], ["2026-11-21", 85.7, 7],
  ["2026-11-20", 83.3, 12], ["2026-11-19", 83.3, 6], ["2026-11-18", 88.9, 9],
].map(([day, value, n]) => ({ day: day as string, value: value as number | null, n: n as number }));
const DAILY: WindowDayN[] = PROD.map((r) => ({ day: r.day, n: r.n }));
const NOW = Date.parse("2026-12-26T08:50:00Z"); // JST 12/26 17:50
const TODAY = "2026-12-26";
const W28 = { day: "2026-12-25", value: 72.5, n: 51 }; // 本番の reply_match_28d（12/25）

t("線は書く側と同じ（owner-model-metrics の窓・判定の番・full-record-solve の要約の古さ）", () => {
  assert.equal(WINDOW_SPAN_DAYS, COMPLETION_WINDOW_DAYS); assert.equal(WINDOW_MIN_N, COMPLETION_MIN_N); assert.equal(SOLVE_FRESH_H, SOLVE_STALE_H);
  for (const d of ["2026-12-25", "2027-01-07", "2026-03-01", "2028-03-01", "2026-01-01"]) assert.equal(windowFromOf(d), replyCompletionFrom(d), d);
  assert.ok(WINDOW_AHEAD_DAYS > 0 && WINDOW_AHEAD_DAYS < WINDOW_SPAN_DAYS, "見込みの線は窓より短い（新しい番0の見込みでは窓の日数の中で必ず切れる＝窓と同じ長さだと毎日赤）");
  assert.ok(SOLVE_NIGHT_GAP_DAYS >= 1);
});

t("12/26 の本番: 主の日 12/25 は 51番（reply_match_28d の 51 と同じ）・新しい番0のままなら主の日 2027-01-07 に 20番＝30番を切る（あと12日）", () => {
  const c = windowCutOf(DAILY, TODAY)!;
  assert.deepEqual(c, { main: "2026-12-25", nowN: 51, already: false, cutDay: "2027-01-07", cutN: 20, daysLeft: 12 });
  // 書く側の数え方（replyCompletionOf）と同じ番の数
  assert.equal(replyCompletionOf(PROD, "2026-12-25").n, c.nowN);
  assert.equal(c.nowN, W28.n, "本番の reply_match_28d（12/25・51番）と同じ");
  // 前の日の朝（主の日 12/24）は 52番（本番の reply_match_28d 12/24 も 52）
  assert.equal(windowCutOf(DAILY, "2026-12-25")!.nowN, 52); assert.equal(replyCompletionOf(PROD, "2026-12-24").n, 52);
  // 切れる日の前の日（主の日 1/06）はまだ 33番（12/10 の13番が窓に残る）
  const before = windowCutOf(DAILY.filter((r) => r.day >= "2026-12-10"), "2027-01-07")!;
  assert.equal(before.nowN, 33); assert.equal(before.already, false);
  assert.equal(windowCutOf(DAILY, "2027-01-08")!.already, true, "主の日 1/07 の朝は もう切れている");
  assert.equal(windowCutOf(DAILY, "2027-01-08")!.nowN, 20);
});

const solve = (o: Partial<SolveFlowFact> = {}): SolveFlowFact => ({ at: new Date(NOW - 5 * H).toISOString(), solved: 240, rows: 260, lastNight: "2026-12-25", textN: 150, textPct: 61.3, routeN: 230, missKeys: 40, worseKeys: 3, ...o });
const fact = (o: Partial<OwnerWindowFact> = {}): OwnerWindowFact => ({ today: TODAY, daily: DAILY, w28: W28, solve: null, ...o });

t("12/26 の本番は赤: 窓が12日で切れるのに、替わりの全部の記録の物差しがまだ一度も回っていない", () => {
  const v = ownerWindowAheadVerdict(fact(), NOW);
  assert.equal(v.state, "bad");
  assert.match(v.why, /^窓（28日・30番から判定）: 主の日 2026-12-25 51番・reply_match_28d 72\.5%（51番・2026-12-25）・竹内さんの新しい番が0のままなら主の日 2027-01-07 に 20番＝30番を切る（あと12日）｜/);
  assert.match(v.why, /替わりの全部の記録の物差し: 夜の回（#1835 ①）がまだ一度も回っていない（exam-cache\/full-record-solve\/summary\.json が無い）＝窓が切れる前に替わりがそろわない（14日前の線）$/);
});

t("替わりがそろえば緑（文の番30以上・要約48時間以内・最後の晩2日以内）・窓がもう切れていても緑", () => {
  const v = ownerWindowAheadVerdict(fact({ solve: solve() }), NOW);
  assert.equal(v.state, "ok", v.why);
  assert.match(v.why, /替わりの全部の記録の物差し: 文 61\.3%（150番）・解いた番 240・最後の晩 2026-12-25・学びに渡す名簿 外れ 40・前の版より悪くなった 3$/);
  const cut = ownerWindowAheadVerdict(fact({ today: "2027-01-08", solve: solve({ lastNight: "2027-01-07", at: new Date(Date.parse("2027-01-07T23:00:00Z")).toISOString() }) }), Date.parse("2027-01-08T00:00:00Z"));
  assert.equal(cut.state, "ok", cut.why); assert.match(cut.why, /^窓（28日・30番から判定）はもう 30番を切っている（主の日 2027-01-07 20番/);
  assert.equal(ownerWindowAheadVerdict(fact({ today: "2027-01-08" }), Date.parse("2027-01-08T00:00:00Z")).state, "bad", "切れたのに替わりが無い＝赤");
});

t("流れ始めても文の番が30に足りない間は、窓が近ければ赤・遠ければ緑", () => {
  const thin = solve({ textN: 7, textPct: 57.1, solved: 10, rows: 10 });
  assert.equal(solveReadyOf(thin, NOW, TODAY).state, "thin");
  const near = ownerWindowAheadVerdict(fact({ solve: thin }), NOW);
  assert.equal(near.state, "bad"); assert.match(near.why, /文 57\.1%（7番）・解いた番 10・最後の晩 2026-12-25・文の番が 30 に足りない（窓の替わりはまだ）・学びに渡す名簿/);
  // 窓が遠い（竹内さんの番が毎日2番ずつあった）→ 様子を添えるだけ
  const busy: WindowDayN[] = Array.from({ length: 28 }, (_, i) => ({ day: new Date(Date.parse("2026-12-25T00:00:00Z") - i * 86_400_000).toISOString().slice(0, 10), n: i < 14 ? 3 : 0 }));
  const far = windowCutOf(busy, TODAY)!;
  assert.ok(far.daysLeft > WINDOW_AHEAD_DAYS, JSON.stringify(far));
  assert.equal(ownerWindowAheadVerdict(fact({ daily: busy, solve: thin }), NOW).state, "ok");
  assert.equal(ownerWindowAheadVerdict(fact({ daily: busy, solve: null }), NOW).state, "ok", "まだ回していない・窓が遠い＝様子だけ");
});

t("一度回した夜の回が止まった・数えるだけで行が無いは窓が遠くても赤", () => {
  const busy: WindowDayN[] = Array.from({ length: 28 }, (_, i) => ({ day: new Date(Date.parse("2026-12-25T00:00:00Z") - i * 86_400_000).toISOString().slice(0, 10), n: i < 14 ? 3 : 0 }));
  const cases: Array<[string, Partial<SolveFlowFact>, string, RegExp]> = [
    ["no_rows", { solved: 0, rows: 0, textN: 0, routeN: 0, missKeys: 0, worseKeys: 0 }, "no_rows", /数えるだけで行が無い（要約はあるが解いた番 0・行 0）/],
    ["no_text", { textN: 0, textPct: null }, "no_text", /数えるだけで文の行が無い（解いた番 240・文の判定 0/],
    ["stale", { at: new Date(NOW - (SOLVE_FRESH_H + 1) * H).toISOString() }, "stale", /要約が古い（49時間前・線 48時間/],
    ["at_bad", { at: "きのう" }, "stale", /要約の時刻が読めない/],
    ["stalled", { lastNight: "2026-12-23" }, "stalled", /解いた行が増えていない（最後の晩 2026-12-23＝3日前・線 2日/],
    ["no_night", { lastNight: null }, "stalled", /最後の晩 —/],
  ];
  for (const [name, o, state, re] of cases) {
    const s = solve(o);
    assert.equal(solveReadyOf(s, NOW, TODAY).state, state, name);
    const v = ownerWindowAheadVerdict(fact({ daily: busy, solve: s }), NOW);
    assert.equal(v.state, "bad", name); assert.match(v.why, re, name); assert.match(v.why, /一度回した物差しが止まった・数えるだけで行が無い（窓が遠くても赤）$/, name);
  }
  // 最後の晩が2日前（1晩抜け）はまだ止まったと読まない
  assert.equal(solveReadyOf(solve({ lastNight: "2026-12-24" }), NOW, TODAY).state, "ready");
  assert.equal(solveReadyOf(solve({ at: new Date(NOW - SOLVE_FRESH_H * H).toISOString() }), NOW, TODAY).state, "ready", "48時間ちょうどは新しい");
});

t("見込みの線ちょうど（あと14日）は近い・あと15日は遠い", () => {
  const only = (day: string): WindowDayN[] => [{ day, n: 30 }];
  const at14 = windowCutOf(only("2026-12-12"), TODAY)!, at15 = windowCutOf(only("2026-12-13"), TODAY)!;
  assert.equal(at14.daysLeft, 14); assert.equal(at14.cutDay, "2027-01-09"); assert.equal(at15.daysLeft, 15);
  assert.equal(ownerWindowAheadVerdict(fact({ daily: only("2026-12-12") }), NOW).state, "bad");
  assert.equal(ownerWindowAheadVerdict(fact({ daily: only("2026-12-13") }), NOW).state, "ok");
});

t("悪い入力: 読めない・行が無い・日付でない・n が数でない・同じ日の2行・主の日より後の行", () => {
  assert.equal(ownerWindowAheadVerdict(undefined, NOW).state, "unknown");
  assert.equal(ownerWindowAheadVerdict(null, NOW).state, "unknown");
  assert.equal(ownerWindowAheadVerdict(fact({ daily: null }), NOW).state, "unknown");
  const empty = ownerWindowAheadVerdict(fact({ daily: [] }), NOW);
  assert.equal(empty.state, "unknown"); assert.match(empty.why, /owner_turn_metric_readable/);
  assert.equal(windowCutOf(DAILY, "12/26"), null, "今日が日付でなければ見込みを出さない");
  assert.equal(ownerWindowAheadVerdict(fact({ today: "x" }), NOW).state, "unknown");
  const messy: WindowDayN[] = [
    { day: "2026-12-26", n: 100 }, // 主の日（12/25）より後＝今日の行は数えない
    { day: "2026-12-20", n: 31 }, { day: "2026-12-20", n: 999 }, // 同じ日の2行目は数えない（新しい順の1行目）
    { day: "きのう", n: 50 }, { day: "2026-12-19", n: -5 }, { day: "2026-12-18", n: Number.NaN }, { day: "2026-12-17", n: null },
  ];
  const c = windowCutOf(messy, TODAY)!;
  assert.equal(c.nowN, 31); assert.equal(c.already, false);
  assert.equal(windowCutOf([{ day: "2026-12-20", n: 29 }], TODAY)!.already, true);
  assert.deepEqual(windowCutOf([{ day: "2026-12-20", n: 0 }], TODAY), { main: "2026-12-25", nowN: 0, already: true, cutDay: "2026-12-25", cutN: 0, daysLeft: 0 });
});

t("要約の読み: 無い・形が崩れた・数が文字で来る", () => {
  assert.equal(solveFlowOf(null), null); assert.equal(solveFlowOf(undefined), null);
  assert.equal(solveFlowOf("x" as unknown as null), null);
  assert.deepEqual(solveFlowOf({}), { at: null, solved: 0, rows: 0, lastNight: null, textN: 0, textPct: null, routeN: 0, missKeys: 0, worseKeys: 0 });
  assert.deepEqual(solveFlowOf({ at: "2026-12-26T00:00:00Z", solved: "120", rows: 130, nights: { last: "2026-12-25" }, items: { text: { n: "79", pct: "62.0" }, route: { n: 118 } }, missKeys: ["a", "b"], worseKeys: [] }),
    { at: "2026-12-26T00:00:00Z", solved: 120, rows: 130, lastNight: "2026-12-25", textN: 79, textPct: 62, routeN: 118, missKeys: 2, worseKeys: 0 });
  const bad = solveFlowOf({ at: 5, solved: -3, nights: { last: "きのう" }, items: { text: { n: Number.NaN, pct: "x" } }, missKeys: "a" })!;
  assert.equal(bad.at, null); assert.equal(bad.solved, 0); assert.equal(bad.lastNight, null); assert.equal(bad.textN, 0); assert.equal(bad.textPct, null); assert.equal(bad.missKeys, 0);
  assert.equal(solveReadyOf(bad, NOW, TODAY).state, "no_rows");
});

t("形: 純関数（DB・LLM・ファイルの読み書きを持たない・判定の型は流れの点検から型だけ）", () => {
  const src = readFileSync(join(__dirname, "..", "owner-window-ahead.ts"), "utf8").replace(/\r\n/g, "\n"); // 取り出しで CRLF になる手元（core.autocrlf）でも同じ
  const code = src.split("\n").filter((l) => !l.trimStart().startsWith("//")).join("\n");
  assert.ok(!/createClient|supabase|node:fs|readFileSync|writeFileSync|fetch\(|llm|deepseek|anthropic|openai/i.test(code), "DB・LLM・ファイルを持たない");
  const imports = code.split("\n").filter((l) => /^import /.test(l));
  assert.deepEqual(imports, ['import type { FlowState } from "./improve-flow-bottlenecks";'], "import は型だけ（流れの点検の正本と輪にならない）");
});

console.log(`owner-window-ahead ok ${ok}`);
