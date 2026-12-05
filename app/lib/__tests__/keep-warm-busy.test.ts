// app/lib/__tests__/keep-warm-busy.test.ts
// 2026-12-05 作業員D（竹内さんの決め 12/05 朝・KB d6391352）: 込む時間帯だけの温め（KEEP_WARM_BUSY・既定 off）の決め方
import { isBusyHourJst, countSameJstHour, KEEP_WARM_BUSY } from "../reply-warm-prefix";
import { STAGED_SWITCHES, stagedOn, STAGE_OFF } from "../switch-stage";

let passed = 0, failed = 0;
function t(name: string, ok: boolean, info?: unknown) {
  if (ok) { passed++; console.log("  ✓ " + name); } else { failed++; console.log("  ✗ " + name + (info !== undefined ? "  " + JSON.stringify(info) : "")); }
}
const jst = (s: string) => Date.parse(s + "+09:00");

console.log("■ 数で決める（直近7日の同じ時・1日1回以上）");
const now = jst("2026-12-05T14:20:00");
const at = (d: number, hm: string) => new Date(jst(`2026-12-0${d}T${hm}:00`)).toISOString();
const calls = [at(1, "14:05"), at(2, "14:30"), at(3, "14:10"), at(4, "14:50"), at(4, "14:55"), at(5, "14:01"), at(2, "13:10"), at(5, "15:00")];
t("同じ時（14時）だけ数える・今より後は数えない", countSameJstHour(calls, now) === 6, countSameJstHour(calls, now));
t("6回/7日＝0.9回/日 は込まない", JSON.stringify(isBusyHourJst(now, 6)) === JSON.stringify({ busy: false, perDay: 0.9, source: "count" }));
t("7回/7日＝1回/日 は込む", isBusyHourJst(now, 7).busy === true);
t("0回 は込まない", isBusyHourJst(now, 0).busy === false);
console.log("■ 数が読めない時は決まった表（9〜19時）");
t("14時は表で込む", isBusyHourJst(now, null).busy && isBusyHourJst(now, null).source === "table");
t("21時は表で込まない", !isBusyHourJst(jst("2026-12-05T21:10:00"), null).busy);
t("8時は表で込まない・9時は込む", !isBusyHourJst(jst("2026-12-05T08:59:00"), null).busy && isBusyHourJst(jst("2026-12-05T09:00:00"), null).busy);
t("表は 9-20・1日1回・7日", KEEP_WARM_BUSY.tableJst === "9-20" && KEEP_WARM_BUSY.minPerHour === 1 && KEEP_WARM_BUSY.days === 7);
console.log("■ スイッチ（既定 off）");
t("名簿に既定 off で入る", STAGED_SWITCHES.some((s) => s.name === "KEEP_WARM_BUSY" && s.defaultStage.kind === "off"));
t("env 無しは off・on で on", !stagedOn("KEEP_WARM_BUSY", {}, STAGE_OFF) && stagedOn("KEEP_WARM_BUSY", { KEEP_WARM_BUSY: "on" }, STAGE_OFF));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
