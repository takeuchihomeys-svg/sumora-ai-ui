// app/lib/__tests__/spend-daily.test.ts — 1日の費用を毎時の控えの差で出す（#1625・決め e7fc620c）。数は 12/24 に DB の控えから写した実物
//   実行: npx tsx app/lib/__tests__/spend-daily.test.ts
import assert from "node:assert/strict";
import { daySpendOf, dailySpendOf, sinceOfKey, creditStateOf, periodBoundsMs, avgDaily, spendMorningLines, dayCostRow, sumProv, isTscRun, examRunsInWindow, type SnapRow } from "../spend-daily";

let ok = 0;
const t = (name: string, fn: () => void) => { try { fn(); ok++; } catch (e) { console.error(`NG ${name}`); throw e; } };
const K_OLD = "2026-11-24T01:19:00.000Z|2026-12-03T15:00:00.000Z";
const K = "2026-12-09T15:00:00.000Z|2026-12-09T15:00:00.000Z";
const at = (s: string) => Date.parse(s);
const snap = (day: string, key: string, c: number, o: number, d: number, pc: number, po: number, pd: number, atIso: string): SnapRow =>
  ({ day, detail: { key, claudeUsd: c, openaiUsd: o, deepseekUsd: d, prod: { claudeUsd: pc, openaiUsd: po, deepseekUsd: pd }, at: at(atIso) } });
// 12/24 に quality_daily の budget:month_sums から写した行（23時 JST の控え・12/24 は 16時の途中の控え）
const S09 = snap("2026-12-09", K_OLD, 169.65, 17.91, 82.67, 155.56, 14.18, 11.68, "2026-12-09T14:00:00Z");
const S10 = snap("2026-12-10", K, 17.30, 8.22, 11.89, 16.88, 2.47, 2.18, "2026-12-10T14:00:00Z");
const S11 = snap("2026-12-11", K, 31.85, 12.23, 22.81, 29.73, 5.16, 8.30, "2026-12-11T14:00:00Z");
const S20 = snap("2026-12-20", K, 123.77, 42.90, 64.92, 120.04, 19.85, 23.66, "2026-12-20T14:00:00Z");
const S21 = snap("2026-12-21", K, 135.15, 44.92, 70.25, 131.43, 21.37, 26.29, "2026-12-21T14:00:00Z");
const S22 = snap("2026-12-22", K, 149.58, 47.36, 73.93, 145.85, 23.81, 29.97, "2026-12-22T14:00:00Z");
const S23 = snap("2026-12-23", K, 161.45, 50.62, 76.79, 157.72, 27.06, 32.46, "2026-12-23T14:00:00Z");
const S24 = snap("2026-12-24", K, 167.24, 52.67, 85.43, 163.52, 28.70, 34.01, "2026-12-24T07:00:00Z");

t("区切りの key を会社ごとに読む（DeepSeek は早い方）", () => {
  assert.equal(sinceOfKey(K_OLD, "claude"), "2026-11-24T01:19:00.000Z");
  assert.equal(sinceOfKey(K_OLD, "openai"), "2026-12-03T15:00:00.000Z");
  assert.equal(sinceOfKey(K_OLD, "deepseek"), "2026-11-24T01:19:00.000Z");
  assert.equal(sinceOfKey(null, "claude"), null);
});
t("前の日との差＝その日の数（統括役が llm_usage_logs で数えた Claude の全体 12/21 11.38・12/22 14.43・12/23 11.87 と合う）", () => {
  assert.equal(daySpendOf(S20, S21).total.claude, 11.38);
  assert.equal(daySpendOf(S21, S22).total.claude, 14.43);
  const d = daySpendOf(S22, S23);
  assert.equal(d.total.claude, 11.87);
  assert.equal(d.reset.length, 0);
  assert.equal(d.gapFrom, null);
  assert.equal(d.fromMs, at("2026-12-22T14:00:00Z"));
  assert.equal(d.toMs, at("2026-12-23T14:00:00Z"));
});
t("試験＝全体−prod（12/23: Claude 0・OpenAI 0.01・DeepSeek 0.37＝12/22 の晩は試験がほぼ無い）", () => {
  const d = daySpendOf(S22, S23);
  assert.deepEqual(d.exam, { claude: 0, openai: 0.01, deepseek: 0.37 });
  assert.equal(sumProv(d.prod), r(11.87 + 3.25 + 2.49));
  assert.equal(sumProv(d.total), r(11.87 + 3.26 + 2.86));
});
t("区切りの日（12/10）は key が変わる＝差を取らずにその日の値（負の数にしない）", () => {
  const d = daySpendOf(S09, S10);
  assert.deepEqual(d.reset, ["claude", "openai", "deepseek"]);
  assert.deepEqual(d.total, { claude: 17.3, openai: 8.22, deepseek: 11.89 });
  assert.deepEqual(d.prod, { claude: 16.88, openai: 2.47, deepseek: 2.18 });
  assert.deepEqual(d.exam, { claude: 0.42, openai: 5.75, deepseek: 9.71 });
});
t("Claude だけ区切りが変わった日は Claude だけその日の値（OpenAI・DeepSeek は差）", () => {
  const a = snap("2026-12-09", "2026-11-09T15:00:00.000Z|2026-11-30T15:00:00.000Z", 150, 20, 60, 140, 10, 10, "2026-12-09T14:00:00Z");
  const b = snap("2026-12-10", "2026-12-09T15:00:00.000Z|2026-11-30T15:00:00.000Z", 12, 22, 66, 11, 11, 12, "2026-12-10T14:00:00Z");
  const d = daySpendOf(a, b);
  assert.deepEqual(d.reset, ["claude", "deepseek"]); // DeepSeek は早い方の区切り（Claude が 11/09→12/09 に動いたので早い方は 11/30 に変わる）
  assert.equal(d.total.claude, 12);
  assert.equal(d.total.openai, 2);
});
t("前の日の控えが無い日は差が2日分以上＝gapFrom に印", () => {
  const d = daySpendOf(S11, S20);
  assert.equal(d.gapFrom, "2026-12-11");
  assert.equal(d.total.claude, r(123.77 - 31.85));
});
t("Claude の補正（CLAUDE_COST_FACTOR）を日の数にも掛ける", () => {
  assert.equal(daySpendOf(S22, S23, { claudeFactor: 1.1 }).total.claude, r(11.87 * 1.1));
});
t("行の並びは問わない・最初の日は出さない", () => {
  const ds = dailySpendOf([S23, S21, S22, S24]);
  assert.deepEqual(ds.map((d) => d.day), ["2026-12-22", "2026-12-23", "2026-12-24"]);
  assert.equal(ds[2].total.deepseek, r(85.43 - 76.79));
});
t("区切りの窓（10日 JST 0時から次の10日）", () => {
  const b = periodBoundsMs(10, at("2026-12-24T07:00:00Z"));
  assert.equal(new Date(b.startMs).toISOString(), "2026-12-09T15:00:00.000Z");
  assert.equal(new Date(b.endMs).toISOString(), "2027-01-09T15:00:00.000Z");
  const c = periodBoundsMs(10, at("2026-12-09T14:00:00Z")); // 12/09 23時 JST はまだ前の区切り
  assert.equal(new Date(c.startMs).toISOString(), "2026-11-09T15:00:00.000Z");
});
t("Claude の枠: 12/24 16時 $167.24・直近7日の平均で 12/27 ごろ届く（統括役の見立て 12/27〜28 と合う）", () => {
  const ds = dailySpendOf([snap("2026-12-16", K, 82.39, 25.46, 55.80, 80.28, 12.57, 17.62, "2026-12-16T14:00:00Z"), snap("2026-12-17", K, 93.48, 27.07, 57.90, 91.37, 14.18, 19.04, "2026-12-17T14:00:00Z"),
    snap("2026-12-18", K, 106.24, 29.09, 60.26, 104.12, 16.20, 21.41, "2026-12-18T14:00:00Z"), snap("2026-12-19", K, 117.34, 32.11, 61.69, 115.22, 19.23, 22.84, "2026-12-19T14:00:00Z"), S20, S21, S22, S23]);
  const avg = avgDaily(ds, "claude", 7)!;
  assert.ok(avg > 10 && avg < 12, `avg ${avg}`);
  const c = creditStateOf({ provider: "Claude", spentUsd: 167.24, creditUsd: 200, resetDay: 10, nowMs: at("2026-12-24T07:00:00Z"), avgDailyUsd: avg });
  assert.equal(c.leftUsd, 32.76);
  assert.ok(c.reachMs != null);
  const reach = new Date(c.reachMs! + 9 * 3_600_000).toISOString().slice(0, 10);
  assert.ok(reach === "2026-12-27" || reach === "2026-12-26", reach);
  assert.ok(c.forecastUsd > 300, `区切りの終わり（1/10）の見込みは暦の月末の見込みより大きい ${c.forecastUsd}`);
  assert.equal(c.over, false);
});
t("越えた枠・勢いが無い枠", () => {
  const over = creditStateOf({ provider: "Claude", spentUsd: 210, creditUsd: 200, resetDay: 10, nowMs: at("2027-01-05T00:00:00Z"), avgDailyUsd: 10 });
  assert.equal(over.over, true);
  assert.equal(over.leftUsd, -10);
  const none = creditStateOf({ provider: "OpenAI", spentUsd: 52.67, creditUsd: 500, resetDay: 10, nowMs: at("2026-12-24T07:00:00Z"), avgDailyUsd: null });
  assert.equal(none.reachMs, null);
  const slow = creditStateOf({ provider: "OpenAI", spentUsd: 52.67, creditUsd: 500, resetDay: 10, nowMs: at("2026-12-24T07:00:00Z"), avgDailyUsd: 3 });
  assert.equal(slow.reachMs, null); // 区切りの終わりまでに届かない
});
t("朝の行: 合計／本番（手元の道具を除く）／試験（判断に使えた回・1回あたり・使えなかった額）／枠", () => {
  const d = daySpendOf(S23, S24);
  const credits = [creditStateOf({ provider: "Claude", spentUsd: 167.24, creditUsd: 200, resetDay: 10, nowMs: at("2026-12-24T07:00:00Z"), avgDailyUsd: 11.9 })];
  const ls = spendMorningLines(d, { tools: { usd: 0.05, n: 156 }, exam: { runs: 5, usable: 2, unusableUsd: 4.8, usdAll: 7.77 }, credits });
  assert.equal(ls.length, 3);
  assert.match(ls[0], /^- 昨日（12-24・控えの差 12\/23 23:00〜12\/24 16:00）の API: 合計 \$/);
  assert.match(ls[0], /手元の道具 \$0\.05・156回を除いた/);
  assert.match(ls[1], /判断に使えた回 2\/5・使えた1回あたり \$[0-9.]+・使えなかった額 \$4\.80/);
  assert.match(ls[2], /^- Claude の枠: \$200\.00 のうち \$167\.24（残り \$32\.76/);
  assert.match(ls[2], /ごろ届く/);
});
t("控えが無い・回の記録が無い時も行は出す（黙って抜けない）", () => {
  assert.match(spendMorningLines(null)[0], /^- 昨日の API の費用: 読めない（/); // 落ちた節として拾われる形
  const ls = spendMorningLines(daySpendOf(S22, S23), {});
  assert.match(ls[1], /回の記録を読めない/);
  assert.match(ls[0], /手元の道具を含む/);
});
t("使えた回が0の日は1回あたりを出さない", () => {
  const ls = spendMorningLines(daySpendOf(S22, S23), { exam: { runs: 3, usable: 0, unusableUsd: 0.3, usdAll: 0.3 } });
  assert.match(ls[1], /使えた1回あたり —（使えた回が0）/);
});
t("quality_daily の1行（day＝その日・value＝合計・内訳は detail）", () => {
  const d = daySpendOf(S22, S23);
  const row = dayCostRow(d, { tools: { usd: 0.02, n: 108 }, exam: { runs: 0, usable: 0, unusableUsd: 0, usdAll: 0 } });
  assert.equal(row.day, "2026-12-23");
  assert.equal(row.metric, "cost:day");
  assert.equal(row.value, sumProv(d.total));
  assert.equal((row.detail.exam as { deepseek: number }).deepseek, 0.37);
  assert.equal(row.n, 0);
});
t("枠の無い会社（DeepSeek）は「越えた」と出さず、区切りからの額と見込みだけ", () => {
  const c = creditStateOf({ provider: "DeepSeek", spentUsd: 85.43, creditUsd: 0, resetDay: 10, nowMs: at("2026-12-24T07:00:00Z"), avgDailyUsd: 3.9 });
  const ls = spendMorningLines(null, { credits: [c] });
  assert.match(ls[1], /^- DeepSeek: 区切りから \$85\.43（枠なし・1日 \$3\.90・区切り 1\/10 まで/);
  assert.doesNotMatch(ls[1], /越えた|⚠/);
});
t("tsc の回の見分け（名前の札・結果の書き出し）", () => {
  assert.equal(isTscRun({ label: "w2-created-tsc1", summary: "tsc 0（GitHub）" }), true);
  assert.equal(isTscRun({ label: "merge-1224b-tsc", summary: null }), true);
  assert.equal(isTscRun({ label: "night-merge-1224b", summary: "tsc 0（GitHub）" }), true);
  assert.equal(isTscRun({ label: "w1-x-tsc2", summary: "点検していない（push できない: …）" }), true);
  assert.equal(isTscRun({ label: "night-merge-1224c", summary: "tsc 型エラー（GitHub・main 1e234d567 より増えた 2件・1ファイル）: …" }), true);
  assert.equal(isTscRun({ label: "w2-kbsit-on", summary: "合格 120→121・良くなった 1・$2.29" }), false);
  assert.equal(isTscRun({ label: "tscope-check", summary: "合格 1→1" }), false); // 語の途中の tsc は札でない
});
t("exam_runs は走った時刻で数える（12/23 の $29.05＝追いつき 70本の $21.28＋その24時間に走った $7.77 を分ける・ここは4本で）", () => {
  const from = at("2026-12-22T21:30:00Z"), to = at("2026-12-23T21:30:00Z"); // 12/23 06:30〜12/24 06:30 JST（朝の1枚の前の24時間）
  const rows = [
    { label: "a", cost_usd: 2.76, summary: "合格", ran_at: "2026-12-15T13:00:00Z", created_at: "2026-12-23T03:00:00Z" },
    { label: "b", cost_usd: 2.93, summary: "合格", ran_at: "2026-12-16T13:00:00Z", created_at: "2026-12-23T03:00:00Z" },
    { label: "c", cost_usd: 12.53, summary: "合格", ran_at: "2026-12-20T13:00:00Z", created_at: "2026-12-23T03:00:00Z" },
    { label: "d", cost_usd: "3.06", summary: "合格", ran_at: "2026-12-21T13:00:00Z", created_at: "2026-12-23T03:00:00Z" },
    { label: "e", cost_usd: 2.29, summary: "合格", ran_at: "2026-12-23T14:00:00Z", created_at: "2026-12-23T14:05:00Z" },
    { label: "f", cost_usd: 5.48, summary: "合格", ran_at: null, created_at: "2026-12-23T18:00:00Z" },
    { label: "g-tsc1", cost_usd: 0, summary: "tsc 0（GitHub）", ran_at: "2026-12-23T05:00:00Z", created_at: "2026-12-23T05:01:00Z" },
    { label: "h-tsc1", cost_usd: 0, summary: "tsc 0（GitHub）", ran_at: "2026-12-16T05:00:00Z", created_at: "2026-12-23T03:00:00Z" },
    { label: "i", cost_usd: 1, summary: "合格", ran_at: "2026-12-24T00:00:00Z", created_at: "2026-12-24T00:01:00Z" }, // 窓の後
  ];
  const w = examRunsInWindow(rows, from, to);
  assert.deepEqual(w.runs.map((r) => r.label), ["e", "f"]);
  assert.equal(w.usd, 7.77);
  assert.equal(w.tsc, 1);
  assert.deepEqual(w.backfill, { n: 4, usd: 21.28 });
  assert.equal(r(w.usd + w.backfill.usd), 29.05);
});

function r(n: number) { return Math.round(n * 100) / 100; }
console.log(`spend-daily ok ${ok}`);
