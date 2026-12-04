// 2026-12-04 作業員L 2代目（台帳 #952・統括役の頼み）: 約束の言葉の期限（今日中・明日中・週末まで・来週 等）と、期日超えを統括に渡した印の読み（古い鍵 op）
// 実行: npx tsx app/lib/__tests__/promise-due-week-words.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promiseDueDay, promiseDueWeekWordDay, promiseDueWeekWordsOn } from "../promise-due";
import { promiseDeadlineMs } from "../promise-deadline";
import { overdueDigestOf } from "../conductor-overdue-promises";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const OFF = {}, ON = { PROMISE_DUE_WEEK_WORDS: "on" };
const day = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString().slice(0, 10));
const thu = Date.parse("2026-12-03T03:00:00Z"); // 木曜 12:00 JST
const sun = Date.parse("2026-12-06T03:00:00Z"); // 日曜 12:00 JST
const jst = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16).replace("T", " ");

t("既定 off・名簿に off・印の決まり", !promiseDueWeekWordsOn({}) && STAGED_SWITCHES.some((s) => s.name === "PROMISE_DUE_WEEK_WORDS" && s.defaultStage.kind === "off") && SWITCH_TARGET_MARK.PROMISE_DUE_WEEK_WORDS === "overdue_week_words");
// 今までの読み（スイッチと関係なく同じ）
t("今日中・本日中＝その日", day(promiseDueDay("本日中にお送り致します", thu, OFF)) === "2026-12-03" && day(promiseDueDay("今日中にお送り致します", thu, ON)) === "2026-12-03");
t("明日中＝次の日（#952 の番の読み）", day(promiseDueDay("明日中に現在募集に出ているお部屋ピックアップさせて頂きます", thu, OFF)) === "2026-12-04");
t("明後日＝2日後", day(promiseDueDay("明後日までにお送り致します", thu, ON)) === "2026-12-05");
t("金曜まで＝その週の金曜", day(promiseDueDay("金曜日までにお送り致します", thu, ON)) === "2026-12-04");
t("週明け・来週の頭＝次の月曜（今までどおり）", day(promiseDueDay("週明けにお送り致します", thu, ON)) === "2026-12-07" && day(promiseDueDay("来週の頭にご連絡致します", thu, ON)) === "2026-12-07");
t("来週の金曜＝次の週の金曜（今までどおり）", day(promiseDueDay("来週の金曜日にお送り致します", thu, ON)) === "2026-12-11");
t("今週中＝その週の日曜（今までどおり）", day(promiseDueDay("今週中にお送り致します", thu, OFF)) === "2026-12-06");
// 新しい読み（on の時だけ）
t("off: 週末まで・来週中は読まない（72時間）", promiseDueDay("週末までにお送り致します", thu, OFF) === null && promiseDueDay("来週中にご連絡致します", thu, OFF) === null);
t("on: 週末まで・土日まで＝その週の日曜", day(promiseDueDay("週末までにお送り致します", thu, ON)) === "2026-12-06" && day(promiseDueDay("土日までにお送り致します", thu, ON)) === "2026-12-06");
t("on: 日曜に言った週末＝その日", day(promiseDueDay("週末までにお送り致します", sun, ON)) === "2026-12-06");
t("on: 来週中・来週＝次の週の日曜", day(promiseDueDay("来週中にご連絡致します", thu, ON)) === "2026-12-13" && day(promiseDueDay("来週お送り致します", thu, ON)) === "2026-12-13");
t("on: 日曜に言った来週＝次の週の日曜", day(promiseDueDay("来週中にお送り致します", sun, ON)) === "2026-12-13");
t("週の言葉が無ければ null（純関数）", promiseDueWeekWordDay("ピックアップ出来次第お送り致します", Date.UTC(2026, 11, 3)) === null);
// 期限の時刻（その日の終わり＝翌日0時 JST）。言葉が無い・出来次第は 72時間
t("期限の時刻: 明日中は次の日の終わり", jst(promiseDeadlineMs("明日中にお送り致します", thu).ms) === "2026-12-05 00:00" && promiseDeadlineMs("明日中にお送り致します", thu).by === "words");
t("期限の時刻: 出来次第は 72時間", promiseDeadlineMs("ピックアップ出来次第お送り致します", thu).by === "default72h");
// 統括に渡した印（odp・古い鍵 op）
t("odp を先に", overdueDigestOf({ odp: "1|pickup|0", op: "1|check|0" }) === "1|pickup|0");
t("11/25 より前の op（期日超えの形）も拾う（#952 の番）", overdueDigestOf({ op: "1|pickup|0" }) === "1|pickup|0");
t("返信の書き出しの op は拾わない", overdueDigestOf({ op: "かしこまりました！！" }) === null && overdueDigestOf(null) === null);
const dump = readFileSync(join(__dirname, "..", "..", "..", "scripts", "dump-decision-odp.ts"), "utf8");
t("書き出しは overdueDigestOf を通す", dump.includes("overdueDigestOf(r.digest)"));
console.log(`promise-due-week-words ok ${n}`);
