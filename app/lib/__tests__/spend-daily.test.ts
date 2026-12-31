// app/lib/__tests__/spend-daily.test.ts — 1日の費用を毎時の控えの差で出す（#1625・決め e7fc620c）。数は 12/24 に DB の控えから写した実物
//   実行: npx tsx app/lib/__tests__/spend-daily.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { daySpendOf, dailySpendOf, sinceOfKey, creditStateOf, periodBoundsMs, avgDaily, spendMorningLines, dayCostRow, sumProv, isTscRun, examRunsInWindow, examWindowsOf, creditOverOf, openaiAllowanceOf, PACE_DAYS, monthSpendRows, monthPaceForecastMetric, type SnapRow } from "../spend-daily";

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

// ─── 2026-12-31 作業員W2（#1625 の続き・統括役 12/31 朝「朝の1枚の費用の悪い3つは数え方の割れ」）: 今朝の本物の控えの行（12/31 に quality_daily の budget:month_sums から写した 23時の行と今朝 07:00 の行）───
//   朝の1枚（12/31 06:40 に始めた self-improve・API の節は 07:00 の行を読んだ）の悪い3つ: 「試験の費用 $18.85」「Claude の月 見込み 278.39」「OpenAI の枠 $100・区切り 1/1・もう越えた」
const K31 = "2026-12-09T15:00:00.000Z|2026-12-09T15:00:00.000Z";
const snapA = (day: string, c: number, o: number, d: number, pc: number, po: number, pd: number, atMs: number, allow: number | null): SnapRow =>
  ({ day, detail: { key: K31, claudeUsd: c, openaiUsd: o, deepseekUsd: d, prod: { claudeUsd: pc, openaiUsd: po, deepseekUsd: pd }, at: atMs, openaiAllowanceUsd: allow, openaiStopShare: allow == null ? null : 0.95, since: "2026-12-09T15:00:00.000Z" } });
const REAL31: SnapRow[] = [
  snapA("2026-12-23", 161.45043649999968, 50.617430930000076, 76.79163635099987, 157.72332009999985, 27.06495746000007, 32.4633006980001, 1798034420106, null),
  snapA("2026-12-24", 170.08795059999943, 53.67396088000004, 85.66369967599961, 166.3608341999996, 29.699338010000083, 34.24044226700007, 1798120820527, null),
  snapA("2026-12-25", 177.86060299999934, 63.62835336000014, 95.68439921199963, 174.13348659999951, 36.94127066000014, 34.89316041300001, 1798207219870, 500),
  snapA("2026-12-26", 187.71510669999913, 70.05492545000006, 105.45430009799945, 183.35101729999928, 43.34904955000014, 35.57447736299993, 1798293619484, 500),
  snapA("2026-12-27", 190.05962649999915, 146.25424923000045, 116.21851564799923, 185.6955370999993, 46.97111606000013, 37.11745754499993, 1798380020001, 500),
  snapA("2026-12-28", 190.8689730999991, 161.8263687700009, 126.69115870799938, 186.50488369999925, 55.078131210000116, 41.0250426969999, 1798466420453, 500),
  snapA("2026-12-29", 191.00441589999906, 180.04734590000118, 134.74468058799943, 186.64032649999922, 61.01474896000008, 42.52615039499983, 1798552819879, 500),
  snapA("2026-12-30", 191.07423069999905, 196.085403210002, 142.51699015599914, 186.7101412999992, 67.23805018000003, 44.78230980899978, 1798639219978, 500),
  snapA("2026-12-31", 191.08270369999906, 198.8597420000023, 151.6044194379997, 186.71861429999922, 67.24329288000004, 45.18638180499977, 1798668020153, 500),
];
const NOW31 = at("2026-12-30T21:40:00Z"); // 12/31 06:40 JST（朝の1枚の now）
const ALL31 = dailySpendOf(REAL31);
const PAST31 = ALL31.filter((x) => x.day <= "2026-12-30");
const YD31 = PAST31.find((x) => x.day === "2026-12-30") ?? null;
const TODAY31 = ALL31.find((x) => x.day > "2026-12-30") ?? null;
t("今朝の控え: 昨日（12/30）の試験は $15.33＝DeepSeek $5.52・OpenAI $9.81・Claude $0（統括役の 12/31 07:30 の数と同じ）・昨日の控えから今朝まで DeepSeek $8.68・OpenAI $2.77", () => {
  assert.deepEqual(YD31?.exam, { claude: 0, openai: 9.81, deepseek: 5.52 });
  assert.equal(sumProv(YD31!.exam), 15.33);
  assert.equal(TODAY31?.day, "2026-12-31");
  assert.deepEqual(TODAY31?.exam, { claude: 0, openai: 2.77, deepseek: 8.68 });
  assert.equal(TODAY31?.total.claude, 0.01, "12/30→12/31 朝の Claude は +$0.0085（本番は 12/27 から OpenAI）");
});
t("試験の窓（examWindowsOf）: 窓の終わりの時刻の札・会社ごとの試験の額・抜けた日の印・空の窓は落とす", () => {
  const ws = examWindowsOf([YD31, null, TODAY31, undefined]);
  assert.deepEqual(ws, [
    { label: "〜12/30 23:00", deepseekUsd: 5.52, claudeUsd: 0, openaiUsd: 9.81, gap: false },
    { label: "〜12/31 07:00", deepseekUsd: 8.68, claudeUsd: 0, openaiUsd: 2.77, gap: false },
  ]);
  const g = examWindowsOf([daySpendOf(REAL31[0], REAL31[2])]); // 12/24 の行が抜けた＝12/23→12/25 の2日分の差
  assert.equal(g[0].gap, true);
  assert.equal(g[0].label, "〜12/25 23:00");
  assert.deepEqual(examWindowsOf([]), []);
  const noAt = examWindowsOf([{ ...YD31!, toMs: null }]);
  assert.equal(noAt[0].label, "12-30 の差");
});
t("勢いは直近3日（PACE_DAYS）: 今朝の Claude は 1日 $0.34（7日だと本番を OpenAI に回す前の日が入って $4.23＝朝の1枚の「1/2 ごろ届く」の元）", () => {
  assert.equal(PACE_DAYS, 3);
  assert.equal(avgDaily(PAST31, "claude", PACE_DAYS), 0.34);
  assert.equal(avgDaily(PAST31, "claude", 7), 4.23);
  assert.equal(avgDaily(PAST31, "openai", PACE_DAYS), 16.61);
});
t("Claude の月: 区切りの平均の見込みは $278.39（朝の1枚と同じ）・直近3日の勢いのままは $194.39＝特典 $200 の内＝悪くない（前の判定は悪い）", () => {
  const c = creditStateOf({ provider: "Claude", spentUsd: 191.08270369999906, creditUsd: 200, resetDay: 10, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "claude", PACE_DAYS), paceDays: PACE_DAYS });
  assert.equal(c.forecastUsd, 278.39);
  assert.equal(c.paceDays, 3);
  assert.equal(c.paceForecastUsd, r(191.08270369999906 + 0.34 * ((c.periodEndMs - NOW31) / 86_400_000)));
  assert.ok(c.paceForecastUsd! > 194 && c.paceForecastUsd! < 195, String(c.paceForecastUsd));
  assert.equal(c.reachMs, null, "直近3日の勢いなら区切りまで届かない");
  assert.equal(creditOverOf(c), false);
  const old = creditStateOf({ provider: "Claude", spentUsd: 191.08270369999906, creditUsd: 200, resetDay: 10, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "claude", 7) });
  assert.ok(old.reachMs != null && old.forecastUsd > old.creditUsd, "前の判定（区切りの平均・7日の勢い）は越える・1/2 ごろ届く");
  const ls = spendMorningLines(YD31, { credits: [c] });
  assert.match(ls[2], /^- Claude の枠: \$200\.00 のうち \$191\.08（残り \$8\.92・区切り 1\/10 まで [0-9.]+日・1日 \$0\.34（直近3日） の勢いなら区切りまで届かない・その勢いの区切りの終わりの見込み \$194\.[0-9]{2}・区切りの平均の勢いなら \$278\.39）$/);
});
t("悪いの判定（creditOverOf）は直近の勢いの見込み: 区切りの平均が内でも勢いのままなら越える時は悪い・勢いが無い時だけ区切りの平均・特典の無い会社は悪くしない", () => {
  const n = at("2027-01-06T15:00:00Z"); // 1/7 JST＝区切りの 90%（28日/31日）
  const spike = creditStateOf({ provider: "Claude", spentUsd: 150, creditUsd: 200, resetDay: 10, nowMs: n, avgDailyUsd: 20 });
  assert.ok(spike.forecastUsd < 200 && spike.paceForecastUsd! > 200, `${spike.forecastUsd} ${spike.paceForecastUsd}`);
  assert.equal(creditOverOf(spike), true);
  const calm = creditStateOf({ provider: "Claude", spentUsd: 150, creditUsd: 200, resetDay: 10, nowMs: at("2026-12-20T15:00:00Z"), avgDailyUsd: 0.5 });
  assert.ok(calm.forecastUsd > 200 && calm.paceForecastUsd! < 200);
  assert.equal(creditOverOf(calm), false);
  const noPace = creditStateOf({ provider: "Claude", spentUsd: 150, creditUsd: 200, resetDay: 10, nowMs: at("2026-12-20T15:00:00Z"), avgDailyUsd: null });
  assert.equal(noPace.paceForecastUsd, null);
  assert.equal(noPace.paceDays, null);
  assert.equal(creditOverOf(noPace), true, "勢いが無い時は区切りの平均（$422.73）で決める");
  const over = creditStateOf({ provider: "Claude", spentUsd: 201, creditUsd: 200, resetDay: 10, nowMs: n, avgDailyUsd: 0 });
  assert.equal(creditOverOf(over), true, "もう越えた");
  assert.equal(creditOverOf(creditStateOf({ provider: "DeepSeek", spentUsd: 151.6, creditUsd: 0, resetDay: 10, nowMs: NOW31, avgDailyUsd: 8.76 })), false);
  assert.equal(creditOverOf({ creditUsd: 200, over: false, forecastUsd: 250, paceForecastUsd: 200 }), false, "ちょうど特典は越えていない");
});
t("勢い 0（使っていない日が続いた）も勢い: 見込み＝今の額・届かない・字は 1日 $0.00（前は「勢いは出せない」）", () => {
  const c = creditStateOf({ provider: "Claude", spentUsd: 191.08, creditUsd: 200, resetDay: 10, nowMs: NOW31, avgDailyUsd: 0, paceDays: 3 });
  assert.equal(c.avgDailyUsd, 0);
  assert.equal(c.paceForecastUsd, 191.08);
  assert.equal(c.reachMs, null);
  assert.match(spendMorningLines(null, { credits: [c] })[1], /1日 \$0\.00（直近3日） の勢いなら区切りまで届かない/);
  assert.equal(creditStateOf({ provider: "Claude", spentUsd: 1, creditUsd: 200, resetDay: 10, nowMs: NOW31, avgDailyUsd: -1 }).paceForecastUsd, null, "負の勢いは読めない値");
});
t("OpenAI の枠と区切りは控えの行（openaiAllowanceOf）: 今朝の行は 500・key の OpenAI の始め 12/10＝区切り 10日・手元の既定は使わない", () => {
  const al = openaiAllowanceOf(REAL31[8].detail, { creditUsd: 100, resetDay: 1 });
  assert.deepEqual(al, { creditUsd: 500, resetDay: 10, localDefault: [] });
  const c = creditStateOf({ provider: "OpenAI", spentUsd: 198.8597420000023, creditUsd: al.creditUsd, resetDay: al.resetDay, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "openai", PACE_DAYS), paceDays: PACE_DAYS, localDefault: al.localDefault });
  assert.equal(c.over, false);
  assert.equal(creditOverOf(c), false);
  assert.equal(new Date(c.periodEndMs).toISOString(), "2027-01-09T15:00:00.000Z");
  const ls = spendMorningLines(null, { credits: [c] });
  assert.match(ls[1], /^- OpenAI の枠: \$500\.00 のうち \$198\.86（残り \$301\.14・区切り 1\/10 まで/);
  assert.doesNotMatch(ls[1], /手元の既定|もう越えた|⚠/);
  const old = creditStateOf({ provider: "OpenAI", spentUsd: 198.8597420000023, creditUsd: 100, resetDay: 1, nowMs: NOW31, avgDailyUsd: 16.61 });
  assert.ok(old.over && new Date(old.periodEndMs + 9 * 3_600_000).toISOString().startsWith("2027-01-01"), "前は手元の既定の $100・区切り 1/1 で「もう越えた」");
});
t("枠と区切りが行に無い時だけ手元の既定（字で出す）・読めない値は手元へ", () => {
  assert.deepEqual(openaiAllowanceOf(REAL31[0].detail, { creditUsd: 100, resetDay: 1 }), { creditUsd: 100, resetDay: 10, localDefault: ["枠"] }, "12/25 より前の行（枠が無い）");
  assert.deepEqual(openaiAllowanceOf({ key: null, openaiAllowanceUsd: 500 }, { creditUsd: 100, resetDay: 1 }), { creditUsd: 500, resetDay: 1, localDefault: ["区切り"] });
  assert.deepEqual(openaiAllowanceOf(null, { creditUsd: 100, resetDay: 1 }), { creditUsd: 100, resetDay: 1, localDefault: ["枠", "区切り"] });
  assert.deepEqual(openaiAllowanceOf({ key: "x|not-a-date", openaiAllowanceUsd: 0 }, { creditUsd: 100, resetDay: 1 }).localDefault, ["枠", "区切り"]);
  assert.equal(openaiAllowanceOf({ key: K31, openaiAllowanceUsd: "500" as unknown as number }, { creditUsd: 100, resetDay: 1 }).creditUsd, 500, "DB の数が字で来ても読む");
  assert.equal(openaiAllowanceOf({ key: "2026-11-24T01:19:00.000Z|2026-12-31T15:00:00.000Z", openaiAllowanceUsd: 500 }, { creditUsd: 100, resetDay: 10 }).resetDay, 1, "OpenAI の始め（2つ目）の JST の日・Claude の始め（1つ目）は見ない");
  const c = creditStateOf({ provider: "OpenAI", spentUsd: 50, creditUsd: 100, resetDay: 1, nowMs: NOW31, avgDailyUsd: 2, localDefault: ["枠"] });
  assert.deepEqual(c.localDefault, ["枠"]);
  assert.match(spendMorningLines(null, { credits: [c] })[1], /・⚠ 枠は手元の既定（控えの行に無い））/);
  assert.match(spendMorningLines(null, { credits: [{ ...c, localDefault: ["枠", "区切り"] }] })[1], /⚠ 枠と区切りは手元の既定/);
});

// ─── 2026-12-31 作業員W2（#1625 ②・統括役の決め B2）: 月の物差しの行（前の2つの名前は今まで通り・直近の勢いのままの見込みは新しい名前）───
t("月の物差しの行（monthSpendRows）: 今朝の本物で Claude は3行＝区切りからの額 191.08・区切りの平均の見込み 278.39（前の名前のまま）・直近3日の勢いの見込み 194.39（新しい名前・n＝3）", () => {
  const c = creditStateOf({ provider: "Claude", spentUsd: 191.08270369999906, creditUsd: 200, resetDay: 10, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "claude", PACE_DAYS), paceDays: PACE_DAYS });
  assert.deepEqual(monthSpendRows(c), [
    { metric: "cost:claude_month_usd", value: 191.08, n: null },
    { metric: "cost:claude_month_forecast_usd", value: 278.39, n: null },
    { metric: "cost:claude_month_pace_forecast_usd", value: 194.39, n: 3 },
  ]);
  assert.equal(monthPaceForecastMetric("Claude"), "cost:claude_month_pace_forecast_usd");
  const ds = creditStateOf({ provider: "DeepSeek", spentUsd: 151.6044194379997, creditUsd: 0, resetDay: 10, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "deepseek", PACE_DAYS), paceDays: PACE_DAYS });
  assert.equal(ds.avgDailyUsd, 8.76);
  assert.deepEqual(monthSpendRows(ds).map((x) => x.metric), ["cost:deepseek_month_usd", "cost:deepseek_month_forecast_usd", "cost:deepseek_month_pace_forecast_usd"], "枠の無い会社も同じ形");
  const oa = creditStateOf({ provider: "OpenAI", spentUsd: 198.8597420000023, creditUsd: 500, resetDay: 10, nowMs: NOW31, avgDailyUsd: avgDaily(PAST31, "openai", PACE_DAYS), paceDays: PACE_DAYS });
  assert.equal(monthSpendRows(oa)[2].metric, "cost:openai_month_pace_forecast_usd");
  assert.ok(monthSpendRows(oa)[2].value > monthSpendRows(oa)[1].value, "OpenAI は直近の勢い（1日 16.61）が区切りの平均より速い＝新しい名前の方が大きい（向きは会社と日で変わる）");
});
t("月の物差しの行 壊す試し: 勢いが無い日は新しい名前を書かない（前の2つは書く）・読めない見込みも書かない・見込み 0 は値", () => {
  const noPace = creditStateOf({ provider: "OpenAI", spentUsd: 50, creditUsd: 500, resetDay: 10, nowMs: NOW31, avgDailyUsd: null });
  assert.deepEqual(monthSpendRows(noPace).map((x) => x.metric), ["cost:openai_month_usd", "cost:openai_month_forecast_usd"]);
  assert.equal(monthSpendRows({ provider: "Claude", spentUsd: 1, forecastUsd: 2, paceForecastUsd: Number.NaN, paceDays: 3 }).length, 2);
  assert.deepEqual(monthSpendRows({ provider: "Claude", spentUsd: 1, forecastUsd: 2, paceForecastUsd: 0, paceDays: 2 })[2], { metric: "cost:claude_month_pace_forecast_usd", value: 0, n: 2 });
});
// 配線（2026-12-31 W2 #1625 ③ と同じ型 T7）: ブレインを OpenAI にした時の見込みの台本も、今の枠を控えの行で読む（行の頭が // の注記は見ない）
t("配線: audit-brain-openai-forecast の今の枠（allowanceNowUsd）は控えの行（openaiAllowanceOf）・手元の既定に落ちた時は字で残す", () => {
  const src = readFileSync(join(__dirname, "..", "..", "..", "scripts", "audit-brain-openai-forecast.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.ok(src.includes("openaiAllowanceOf(") && src.includes(".eq(\"metric\", BUDGET_SNAPSHOT_METRIC)") && src.includes("allowanceUsd, allowanceNowUsd, allowanceNowFrom,"));
  assert.ok(!src.includes("const allowanceNowUsd = readBudgetConfig(process.env).openaiAllowanceUsd"), "前の形（手元の env の既定だけ）");
});

function r(n: number) { return Math.round(n * 100) / 100; }
console.log(`spend-daily ok ${ok}`);
