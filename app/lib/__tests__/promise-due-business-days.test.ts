// 2026-12-02 作業員L（遅れの照らし: B1 の遅れの新しい10件が全部週末をまたいでいた）: 期限の言葉が無い約束を管理会社の営業日の時間で数える（PROMISE_DUE_BUSINESS_DAYS・既定 off）
// 実行: npx tsx app/lib/__tests__/promise-due-business-days.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { promiseDeadlineMs, addBusinessHoursMs, promiseDueBusinessDaysOn } from "../promise-deadline";
import { STAGED_SWITCHES } from "../switch-stage";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";

const J = (s: string) => Date.parse(`${s}+09:00`); // JST
const iso = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 16);
const ON = { PROMISE_DUE_BUSINESS_DAYS: "on" };

// 既定 off＝今まで通り 72時間
assert.ok(!promiseDueBusinessDaysOn({}));
assert.equal(promiseDeadlineMs("確認してご連絡します", J("2026-12-04T15:00"), "check", {}).ms, J("2026-12-07T15:00"), "off は金曜15時+72h＝月曜15時");
// on: 金曜15時の約束 → 土日を数えない＝水曜15時
assert.equal(iso(promiseDeadlineMs("確認してご連絡します", J("2026-12-04T15:00"), "check", ON).ms), "2026-12-09T15:00");
// 平日の中だけなら同じ（月曜10時→木曜10時）
assert.equal(iso(promiseDeadlineMs("探してお送りします", J("2026-12-07T10:00"), "pickup", ON).ms), "2026-12-10T10:00");
// 土曜に約束 → 月曜0時から数える＝木曜0時
assert.equal(iso(addBusinessHoursMs(J("2026-12-05T20:00"), 72)), "2026-12-10T00:00");
// 年末年始（12/29〜1/3）と祝日（1/11）をまたぐ: 12/28 月曜12時 → 12/28 の12時間＋1/4〜1/5 の48時間＋1/6 の12時間（1/11 は手前）＝1/6 12時
assert.equal(iso(addBusinessHoursMs(J("2026-12-28T12:00"), 72)), "2027-01-06T12:00");
// 期限の言葉がある約束は変えない
assert.equal(promiseDeadlineMs("明日ご連絡します", J("2026-12-04T15:00"), "check", ON).by, "words");
assert.equal(promiseDeadlineMs("明日ご連絡します", J("2026-12-04T15:00"), "check", ON).ms, promiseDeadlineMs("明日ご連絡します", J("2026-12-04T15:00"), "check", {}).ms);
// 種類ごとの時間（PROMISE_DUE_BY_KIND）は 12/02 に退役（竹内さんの決め #75＝72時間のまま）: on にしても営業日の 72時間＝金曜15時 → 水曜15時（合わせ 12/02）
assert.equal(iso(promiseDeadlineMs("確認してご連絡します", J("2026-12-04T15:00"), "check", { ...ON, PROMISE_DUE_BY_KIND: "on" }).ms), "2026-12-09T15:00");

// 名簿（既定 off）・印
const r = STAGED_SWITCHES.find((x) => x.name === "PROMISE_DUE_BUSINESS_DAYS");
assert.ok(r && r.defaultStage.kind === "off");
assert.equal(SWITCH_TARGET_MARK.PROMISE_DUE_BUSINESS_DAYS, "overdue_business_days");
const core = readFileSync(join(__dirname, "..", "brain-core.ts"), "utf8");
assert.ok(core.includes("materialMarks.overdue_business_days = 1"), "ブレインの期日超えの材料の所で印");
// 画面からも読まれる＝switch-stage を import しない
assert.ok(!/from "\.\/switch-stage"/.test(readFileSync(join(__dirname, "..", "promise-deadline.ts"), "utf8")));
console.log("promise-due-business-days ok");
