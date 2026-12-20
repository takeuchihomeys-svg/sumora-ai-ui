// npx tsx app/lib/__tests__/move-in-range.test.ts
// 2026-12-11 作業員D: 入居時期の文→日付の範囲（from/to）と急ぎ／未定（move-in-range.ts・MOVE_IN_RANGE_API 既定 off）
//   値は本番の move_in_time（379行・12/11 に全部当てて目で読んだ）から。今日は 2026-12-11（JST）に固定
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { moveInRangeOf } from "../move-in-range";
import { STAGED_SWITCHES } from "../switch-stage";

let n = 0;
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const NOW = "2026-12-11T03:00:00Z"; // JST 12/11 12:00
const r = (raw: string | null, setAt = "2026-12-01T00:00:00Z") => moveInRangeOf(raw, { nowIso: NOW, setAtIso: setAt });
const ft = (raw: string, setAt?: string) => { const x = r(raw, setAt); return `${x.from ?? "-"}〜${x.to ?? "-"}`; };

// ── 期限（〇月までに・年内）＝始まりは今（KB 6f986e1d）
eq(ft("2月までに"), "2026-12-11〜2027-02-28", "2月までに＝今から2月末");
ok(r("2月までに").deadline, "期限");
eq(ft("来年3月までに"), "2026-12-11〜2027-03-31", "来年3月までに");
eq(ft("12月下旬まで"), "2026-12-11〜2026-12-31", "12月下旬まで");
eq(ft("年内"), "2026-12-11〜2026-12-31", "年内");
eq(ft("今年中"), "2026-12-11〜2026-12-31", "今年中");
eq(ft("年末から来年3月辺りまで", "2026-09-19T00:00:00Z"), "2026-12-11〜2027-03-31", "3月は終わり（始まりでない）");
// ── 月・旬・幅
eq(ft("3月中旬", "2026-12-07T00:00:00Z"), "2027-03-11〜2027-03-20", "3月中旬");
eq(ft("1月"), "2027-01-01〜2027-01-31", "1月");
eq(ft("1月末頃"), "2027-01-31〜2027-01-31", "1月末頃");
eq(ft("12月下旬"), "2026-12-21〜2026-12-31", "12月下旬");
eq(ft("1〜2月"), "2027-01-01〜2027-02-28", "1〜2月");
eq(ft("2月3月", "2026-11-20T00:00:00Z"), "2027-02-01〜2027-03-31", "2月3月は2月3日でない");
eq(ft("2027年2〜4月"), "2027-02-01〜2027-04-30", "年つきの幅");
eq(ft("12月半ば～1月半ばの間", "2026-11-04T00:00:00Z"), "2026-12-11〜2027-01-20", "始まりが過ぎていれば今日");
eq(ft("現在〜3月頃", "2026-05-19T00:00:00Z"), "2026-12-11〜2027-03-31", "現在〜は今から");
eq(ft("12/13", "2026-11-20T00:00:00Z"), "2026-12-13〜2026-12-13", "月/日");
// ── 終わりの細かい言い方（統括役 12/11: 月初＝〜10日・中旬＝〜20日・下旬＝月末・N週目＝N×7日・parseMoveInWant は変えない）
eq(ft("12月下旬から1月1週目", "2026-12-01T00:00:00Z"), "2026-12-21〜2027-01-07", "1週目＝7日");
eq(ft("1月2週目まで"), "2026-12-11〜2027-01-14", "2週目＝14日");
eq(ft("1月月初まで"), "2026-12-11〜2027-01-10", "月初＝10日");
eq(ft("1月中旬まで"), "2026-12-11〜2027-01-20", "中旬＝20日");
eq(ft("1月下旬"), "2027-01-21〜2027-01-31", "下旬＝月末");
eq(ft("2月5週目"), "2027-02-01〜2027-02-28", "5週目は月末で止める");
eq([r("12月月初まで", "2026-10-14T00:00:00Z").kind, r("12月月初まで", "2026-10-14T00:00:00Z").to], ["past", null], "12月月初まで（12/10）は 12/11 には過ぎた");
eq(ft("12月中旬から1月"), "2026-12-11〜2027-01-31", "始まりの月の旬は終わりを触らない");
// ── 始まりだけ
eq(ft("3月以降", "2026-12-07T00:00:00Z"), "2027-03-01〜-", "3月以降");
eq(ft("4月から", "2026-05-19T00:00:00Z"), "2026-12-11〜-", "5月に書いた4月から＝もう始まっている（来年4月にしない）");
eq(r("年末以降").from, null, "年末以降は日を決めない");
eq(r("年末以降").kind, "after", "年末以降は始まりだけ");
// ── 急ぎ・未定
for (const s of ["すぐにでも", "最短", "即日", "至急", "即時", "早期", "できる限りすぐに入居したい"]) {
  eq([r(s).urgency, r(s).from, r(s).to], ["urgent", "2026-12-11", null], `急ぎ: ${s}`);
}
for (const s of ["未定", "いつでも", "決まり次第", "まだ決めていません", "物件見つかり次第"]) {
  eq([r(s).urgency, r(s).from, r(s).to], ["undecided", null, null], `未定: ${s}`);
}
ok(r("良い物件あればすぐにでも").earlyOk && r("良い物件あればすぐにでも").urgency === "urgent", "良い物件があればすぐ＝急ぎ＋早めOK");
eq([r("年内、即日希望").urgency, r("年内、即日希望").to], ["urgent", "2026-12-31"], "年内、即日＝急ぎで年内まで");
// ── 読めない・推測しない
for (const s of ["来年", "1年以内", "21日16時希望", "初期費用が払える時"]) {
  const x = r(s);
  eq([x.kind, x.from, x.to, x.raw], ["unread", null, null, s], `読めない: ${s}`);
}
for (const s of ["冬", "2ヶ月後くらい", "半年以内"]) eq([r(s).kind, r(s).from, r(s).to], ["vague", null, null], `目安は日付にしない: ${s}`);
eq([r("11月上旬", "2026-10-27T00:00:00Z").kind, r("11月上旬", "2026-10-27T00:00:00Z").from], ["past", null], "過ぎた月は日付にしない");
eq([r("").kind, r("").raw, r(null).from], ["none", null, null], "空");
// ── 110日の線（#737）
eq(r("3月中旬", "2026-12-07T00:00:00Z").searchNow, true, "3/11 は 90日先＝今から探す");
eq(r("2027年4月").searchNow, false, "4/1 は 111日先＝今からではない");
eq(r("未定").searchNow, null, "未定は分からない");
// ── 悪い入力: 今の時刻が壊れていても投げない
ok(moveInRangeOf("1月", { nowIso: "x", setAtIso: "y" }).to !== undefined, "壊れた時刻でも投げない");
// ── 配線: スイッチ既定 off・GET ?id= が段で読む・拡張は触らない
const row = STAGED_SWITCHES.find((s) => s.name === "MOVE_IN_RANGE_API");
ok(row && row.defaultStage.kind === "off", "MOVE_IN_RANGE_API 既定 off");
const route = readFileSync(join(__dirname, "..", "..", "api", "property-customers", "route.ts"), "utf8");
ok(/if \(stagedOn\("MOVE_IN_RANGE_API"\)\)/.test(route) && route.includes(".move_in_range = moveInRangeOf("), "GET ?id= が move_in_range を足す");
ok(route.indexOf('stagedOn("MOVE_IN_RANGE_API")') > route.indexOf("if (singleId && result.length === 1) {"), "1人の時だけ");

console.log(`move-in-range: ${n} OK`);
