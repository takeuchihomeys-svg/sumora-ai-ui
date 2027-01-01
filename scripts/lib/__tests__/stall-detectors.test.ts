// scripts/lib/__tests__/stall-detectors.test.ts — 型で数える止まりの見張りと、赤い行を台帳に入れる計画（KB ec8cb2ad・c6a9eb08・12/23 の実物で）
//   実行: npx tsx scripts/lib/__tests__/stall-detectors.test.ts
import assert from "node:assert/strict";
import { abandonedLedger, lastLineByTask, silentThreads, metricsFlow, cronCadence, unloggedCrons, countByOwner, droppedWithoutReason, ownerDroppedUnconfirmed, sectionFailsOfLines, sectionFailStreak, familyStalls, mergeFamilyDays, writerWhereOf, type CronRun, type LedgerRow } from "../stall-detectors";
import { sweepPlan } from "../../work-log-sweep";
import { taskLedgerIds, threadHoldOf } from "../stall-detectors"; // 2027-01-02 統括役（work_log_unclosed・作業名の #番号で台帳に結ぶ）・別の1行
import { stopReasonBlocker } from "../../work-items";
import { planFlowLedger, FLOW_LEDGER_PREFIX } from "../flow-ledger-sync";
import { closeNextStep, FLOW_LINE_MARK } from "../flow-ledger-sync"; // 2026-12-31 統括役: 閉じる時に前の next_step を消さない・別の1行
import { LINE_MARK } from "../close-line";
import type { FlowResult } from "../improve-flow-bottlenecks";
import { lowNStreak, OWNER_TURN_MEASURES } from "../stall-detectors"; // 12/24 W1（#1600）: 上の import の行は W2 も足すので別の1行
import { needsSameHourProbe, sameHourProbeWindows, sameHourDaysIn } from "../stall-detectors"; // 12/25 統括役（keep-warm の夜の誤った赤）: 別の1行
import { readFileSync } from "node:fs"; // 12/27 統括役（#1888）: 見積の族の書き手の形を見る
import { join } from "node:path";
import { workersOf } from "../stall-detectors"; // 12/25 W1（#1701 (ii)）: 別の1行
import { cronNearLimit, CRON_NEAR_LIMIT_PCT } from "../stall-detectors"; // 2026-12-31 統括役（#2165・cron_near_limit）: 別の1行
import { stampedLines, conductorLineKind, conductorWaits, CONDUCTOR_WAIT_HOURS } from "../stall-detectors"; // 2027-01-01 統括役（#2190 ②）: 統括役の OK 待ち・別の1行

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const H = 3_600_000, D = 24 * H;
const NOW = Date.parse("2026-12-23T05:00:00Z"); // JST 12/23 14:00
const iso = (ms: number) => new Date(ms).toISOString();

// ── 台帳の投げ出し ──
const row = (id: number, stage: string, ageD: number, priority: number | null = 1, owner = "作業員A"): LedgerRow => ({ id, stage, priority, owner, updatedAt: iso(NOW - ageD * D), title: `【決定】作業 ${id}` });
t("building・testing は3日・blocked は7日を超えたら投げ出しの候補", () => {
  const ab = abandonedLedger([row(1, "building", 4), row(2, "testing", 2), row(3, "blocked", 6), row(4, "blocked", 8), row(5, "todo", 30)], NOW);
  assert.deepEqual(ab.map((r) => r.id), [4, 1]); // 同じ優先なら古い順
});
t("優先の小さい順・同じなら古い順", () => {
  const ab = abandonedLedger([row(1, "building", 4, 2), row(2, "building", 9, 0), row(3, "building", 5, 0)], NOW);
  assert.deepEqual(ab.map((r) => r.id), [2, 3, 1]);
});
// 2026-12-29 統括役（15:42 の流れの点検で柱7 の頭 #1782 が投げ出しの候補に出た）: 柱の頭の行（段は決まりで building のまま）は数えない
t("柱の頭の行（【絶対・柱N】）は投げ出しの候補にしない・柱の子と似た題は今まで通り数える", () => {
  const head = { ...row(1782, "building", 3.2, 0, "統括役"), title: "【絶対・柱7】第2の竹内: 竹内さんの考え方（根本・地図・連携・反映）で絶対リストを毎朝点検し" };
  const head2 = { ...row(1785, "testing", 9, 0, "統括役"), title: "【絶対・柱9】DB の整理整頓" };
  const kid = { ...row(1827, "building", 4, 0, "統括役"), title: "竹内さんの指示が来たら、設計知見と第2の竹内で最善の方法を考えて伝える（【絶対・柱7】の子）" };
  const notHead = { ...row(9, "building", 5, 0), title: "【絶対・最優先】柱の話（柱の頭ではない）" };
  const ab = abandonedLedger([head, head2, kid, notHead], NOW);
  assert.deepEqual(ab.map((r) => r.id), [9, 1827]); // 頭の2行は外す・子と【絶対・最優先】は数える（同じ優先 0 は古い順＝5日の #9 が先）
  // 直す前の形（頭も数える）なら頭の2行が先に出ていた＝この試験が止める
  assert.equal(abandonedLedger([head], NOW).length, 0);
});
t("持ち主ごとの数（12/23 の実物の形: 作業員A 49・作業員L 41）", () => {
  const rows = [...Array.from({ length: 3 }, (_, i) => row(i, "building", 5)), row(9, "building", 5, 1, "作業員L")];
  assert.equal(countByOwner(rows), "作業員A 3・作業員L 1");
});

// ── work_log の黙った止まり ──
t("作業ごとの最後の行で見る・途中のまま3日超えだけ数える（待ち・止めは理由つきなので数えない）", () => {
  const th = lastLineByTask([
    { task: "A", status: "progress", created_at: iso(NOW - 5 * D) },
    { task: "A", status: "done", created_at: iso(NOW - 4 * D) },
    { task: "B", status: "progress", created_at: iso(NOW - 4 * D) },
    { task: "C", status: "waiting_owner", created_at: iso(NOW - 9 * D) },
    { task: "D", status: "started", created_at: iso(NOW - 1 * D) },
    { task: "E", status: "started", created_at: iso(NOW - 40 * D) },
  ]);
  assert.deepEqual(silentThreads(th, NOW).map((x) => x.task), ["E", "B"]);
});

// ── 物差しの流れ（12/23 の実物: 12/08 1,521行 → 12/22 134行）──
t("昨日が14日の3番目に多い日の半分を下回る＝落ちた形が数で見える", () => {
  const days = [134, 39, 39, 39, 39, 39, 39, 39, 579, 1172, 1598, 1521, 1500, 1400, 1450].map((rows, i) => ({ day: `d${String(i).padStart(2, "0")}`, rows }));
  const r = metricsFlow(days)!;
  assert.equal(r.last, 134);
  assert.equal(r.base, 1500); // 1598・1521 の次（1〜2日の入れ直しの山に引っ張られない）
  assert.ok(r.last < r.base / 2);
});
t("8日分に足りなければ判断しない", () => assert.equal(metricsFlow([{ day: "a", rows: 1 }]), null));

// ── 朝の報告の竹内さんの番の物差しが読める数か（12/24 W1・#1600・統括役の決め「n<10 の日が3日続いたら赤」）──
t("12/24 の実物: 文が3日続けて0番・両方の行なし＝読めない組・一手は窓（growth:combo）で読める", () => {
  const days: Array<{ day: string; n: Record<string, number | null> }> = [
    { day: "2026-12-23", n: { reply_match: 0, aix_first_match: 0, "growth:combo:本当の一致": 23 } },
    { day: "2026-12-22", n: { reply_match: 0, aix_first_match: 0, "growth:combo:本当の一致": 23 } },
    { day: "2026-12-21", n: { reply_match: 0 } },
    { day: "2026-12-10", n: { reply_match: 13 } },
  ];
  const r = lowNStreak(days)!;
  assert.deepEqual(r.days, ["2026-12-23", "2026-12-22", "2026-12-21"]);
  assert.deepEqual(r.low.map((x) => x.measure), ["文", "両方"]);
  assert.deepEqual(r.best["一手"], [23, 23, 0]);
});
t("窓が n≥10 なら1日の値が0番でも読める", () => {
  const d = (day: string) => ({ day, n: { reply_match: 0, aix_first_match: 0, "owner_model:takeuchi_turn:text": 37, "owner_model:takeuchi_turn:move": 23, "owner_model:takeuchi_turn": 18 } });
  assert.equal(lowNStreak([d("2026-12-26"), d("2026-12-25"), d("2026-12-24")])!.low.length, 0);
});
t("3日のうち1日でも読めれば続いていない・日は新しい順に直す・null は0", () => {
  const r = lowNStreak([{ day: "2026-12-21", n: { reply_match: 12 } }, { day: "2026-12-23", n: { reply_match: 3 } }, { day: "2026-12-22", n: { reply_match: null } }], { 文: ["reply_match"] })!;
  assert.deepEqual(r.days, ["2026-12-23", "2026-12-22", "2026-12-21"]);
  assert.equal(r.low.length, 0);
  assert.deepEqual(r.best["文"], [3, 0, 12]);
});
t("物差しのある日が3日に足りなければ判断しない・線と日数は変えられる", () => {
  assert.equal(lowNStreak([{ day: "a", n: {} }, { day: "b", n: {} }]), null);
  assert.equal(lowNStreak([{ day: "b", n: { x: 5 } }, { day: "a", n: { x: 5 } }], { x: ["x"] }, { min: 5, streak: 2 })!.low.length, 0);
  assert.equal(lowNStreak([{ day: "b", n: { x: 4 } }, { day: "a", n: { x: 4 } }], { x: ["x"] }, { min: 5, streak: 2 })!.low.length, 1);
});
t("組は朝の報告の3つ（文・一手・両方）で、14日の窓の物差しを含む", () => {
  assert.deepEqual(Object.keys(OWNER_TURN_MEASURES), ["文", "一手", "両方"]);
  assert.ok(OWNER_TURN_MEASURES["文"].includes("owner_model:takeuchi_turn:text") && OWNER_TURN_MEASURES["一手"].includes("growth:combo:本当の一致") && OWNER_TURN_MEASURES["両方"].includes("owner_model:takeuchi_turn"));
});

// ── 繰り返す仕事 ──
const every = (n: number, gapMs: number, lastAgoMs: number, ok = true): CronRun[] => Array.from({ length: n }, (_, i) => ({ at: iso(NOW - lastAgoMs - i * gapMs), ok }));
t("毎分の仕事（60回が1時間）: 2時間止まれば止まり・30分なら動いている", () => {
  assert.equal(cronCadence(every(60, 60_000, 2 * H), NOW).state, "stale");
  assert.equal(cronCadence(every(60, 60_000, 30 * 60_000), NOW).state, "ok");
});
t("毎時0分だけ書く毎分の仕事（hourly）: 4時間止まれば止まり", () => {
  assert.equal(cronCadence(every(60, H, 4 * H), NOW).state, "stale");
  assert.equal(cronCadence(every(60, H, 30 * 60_000), NOW).state, "ok");
});
t("夜だけ3回まとめて回る仕事を、昼に止まりと数えない・26時間を超えたら止まり", () => {
  // JST 01:00・02:00・03:00 に毎晩（UTC 16・17・18時）
  const nightly = (days: number, skipLatestDays = 0): CronRun[] => Array.from({ length: days }, (_, d) => [16, 17, 18].map((h) => ({ at: iso(Date.parse("2026-12-22T00:00:00Z") - (d + skipLatestDays) * D + h * H), ok: true }))).flat();
  assert.equal(cronCadence(nightly(20), NOW).state, "ok"); // 最後は 12/23 03:00 JST＝11時間前
  assert.equal(cronCadence(nightly(20, 2), NOW).state, "stale"); // 最後が2日前の晩
});
t("実物: keep-warm（込む時だけ昼に10分ごと・60回が昼の10時間）は、前の3日の同じ時刻に回っていなければ夜の静けさを止まりと数えない", () => {
  // 12/24 11:00〜20:50 JST に10分ごと（UTC 02:00〜11:50）・今は 12/25 01:10 JST（UTC 12/24 16:10）＝最後から4時間20分（12/25 の流れの点検の誤った赤）
  const now = Date.parse("2026-12-24T16:10:00Z");
  const runs: CronRun[] = Array.from({ length: 60 }, (_, i) => ({ at: iso(Date.parse("2026-12-24T11:50:00Z") - i * 10 * 60_000), ok: true }));
  assert.equal(needsSameHourProbe(runs), true);
  assert.equal(cronCadence(runs, now, { sameHourDays: 0 }).state, "ok");
  assert.equal(cronCadence(runs, now, { sameHourDays: 1 }).state, "ok");
  assert.equal(cronCadence(runs, now, { sameHourDays: 2 }).state, "stale"); // 前の晩も同じ時刻に回っていた＝本当の止まり
  assert.equal(cronCadence(runs, now).state, "stale"); // 数えていない時は今まで通り（止まりを見逃さない側）
  assert.equal(cronCadence(runs, Date.parse("2026-12-25T14:00:00Z"), { sameHourDays: 0 }).state, "stale"); // 静かでも26時間を超えたら止まり
});
t("同じ時刻の窓を読むのは、60回が20時間に収まる仕事だけ・窓は前の日の同じ時刻の手前1時間（12/26 に ±1時間から変えた）", () => {
  assert.equal(needsSameHourProbe(every(60, D, 3 * H)), false); // 毎日の仕事は今まで通り日で見る
  assert.equal(needsSameHourProbe(every(2, 60_000, 0)), false);
  const w = sameHourProbeWindows(Date.parse("2026-12-24T16:10:00Z"), 3);
  assert.deepEqual(w[0], { from: "2026-12-23T15:10:00.000Z", to: "2026-12-23T16:10:00.000Z" });
  assert.equal(w.length, 3); assert.equal(w[2].from, "2026-12-21T15:10:00.000Z"); assert.equal(w[2].to, "2026-12-21T16:10:00.000Z");
});
t("実物: keep-warm（毎日 9:00〜21:30 JST に10分ごと）は、昼の始まりの手前（12/26 08:27 JST）に前の日の 9時台の回を窓に入れない＝赤にしない", () => {
  // 12/23〜12/25 の 09:00〜21:30 JST（UTC 00:00〜12:30）に10分ごと・今は 12/26 08:27 JST（UTC 12/25 23:27）＝最後（12/25 21:30）から約11時間
  const now = Date.parse("2026-12-25T23:27:00Z");
  const day = (d: string): CronRun[] => Array.from({ length: 76 }, (_, i) => ({ at: iso(Date.parse(`${d}T00:00:00Z`) + i * 10 * 60_000), ok: true }));
  const all = [...day("2026-12-23"), ...day("2026-12-24"), ...day("2026-12-25")];
  const recent60 = [...all].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  assert.equal(needsSameHourProbe(recent60), true);
  const days = sameHourDaysIn(all.map((r) => r.at), sameHourProbeWindows(now, 3));
  assert.equal(days, 0); // 前の日の 07:27〜08:27 JST に回は無い（±1時間なら 09:00〜09:27 の回が入って 3 だった）
  assert.equal(cronCadence(recent60, now, { sameHourDays: days }).state, "ok");
  // 守る側: 昼の間（前の日も同じ時刻に回っていた）に1時間を超えて記録が無ければ止まり（12/26 14:00 JST に最後が 12:30 JST）
  const noon = Date.parse("2026-12-26T05:00:00Z");
  const upTo1230 = [...all, ...Array.from({ length: 22 }, (_, i) => ({ at: iso(Date.parse("2026-12-26T00:00:00Z") + i * 10 * 60_000), ok: true }))];
  const r60 = [...upTo1230].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  assert.equal(needsSameHourProbe(r60), true); // 60回の幅が20時間を超えても（12/25 15:10〜12/26 12:30）窓を読む
  const dNoon = sameHourDaysIn(upTo1230.map((r) => r.at), sameHourProbeWindows(noon, 3));
  assert.equal(dNoon, 3);
  assert.equal(cronCadence(r60, noon, { sameHourDays: dNoon }).state, "stale");
});
t("実物: staff-todo-list（毎日 10:30〜20:30 JST に1時間ごと）は、今日の最初の回の前（12/26 10:15 JST）に前の日の 10:31 の回を「今の時刻」に数えない＝赤にしない", () => {
  // 12/21〜12/25 の 10:31〜20:31 JST（UTC 01:31〜11:31）に1時間ごと・今は 12/26 10:15 JST（UTC 01:15）＝最後（12/25 20:31）から約14時間（12/26 10時台の流れの点検の誤った赤）
  const day = (d: string): CronRun[] => Array.from({ length: 11 }, (_, i) => ({ at: iso(Date.parse(`${d}T01:31:00Z`) + i * H), ok: true }));
  const all = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25"].flatMap(day);
  const recent60 = [...all].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  const now = Date.parse("2026-12-26T01:15:00Z");
  assert.equal(needsSameHourProbe(recent60), true);
  const days = sameHourDaysIn(all.map((r) => r.at), sameHourProbeWindows(now, 3));
  assert.equal(days, 0); // 前の日の 09:15〜10:15 JST に回は無い
  assert.equal(cronCadence(recent60, now, { sameHourDays: days }).state, "ok"); // 前は 10:31 の回が「同じ時（10時）」に当たって stale だった
  assert.equal(cronCadence(recent60, now).state, "ok"); // 数えていない時も、今より後の分の回は「今の時刻」に入れない
  // 守る側: 今日の 10:30 の回が来ないまま 10:45 になれば止まり（前の日の 09:45〜10:45 に 10:31 の回がある）
  const late = Date.parse("2026-12-26T01:45:00Z");
  const dLate = sameHourDaysIn(all.map((r) => r.at), sameHourProbeWindows(late, 3));
  assert.equal(dLate, 3);
  assert.equal(cronCadence(recent60, late, { sameHourDays: dLate }).state, "stale");
  assert.equal(cronCadence(recent60, late).state, "stale");
});
t("守る側: 2時間ごとに一日中回る仕事は、手前の窓（1時間）に回が無くても、2時間前までに回る時刻なら止まりを見つける", () => {
  // 偶数の時（JST 0・2・…・22 時）に回る・最後は 12/26 08:00 JST・今は 15:30 JST（10:00 から 14:00 の3回が抜けた）
  const runs: CronRun[] = Array.from({ length: 60 }, (_, i) => ({ at: iso(Date.parse("2026-12-25T23:00:00Z") - i * 2 * H), ok: true }));
  const now = Date.parse("2026-12-26T06:30:00Z");
  const days = sameHourDaysIn(runs.map((r) => r.at), sameHourProbeWindows(now, 3));
  assert.equal(days, 0); // 14:30〜15:30 の窓に偶数の時の回は無い
  assert.equal(cronCadence(runs, now, { sameHourDays: days }).state, "stale"); // 14:00 の回（今の1.5時間前の時刻）が前の日にある＝今の時間帯にいつも回る
});
t("実物: viewing-morning-greeting（毎日 06:00〜20:30 JST に30分ごと）は、その日の窓が閉じた後（12/26 22:02 JST）に前の日の 20:30 の回を「今の時間帯」に数えない＝赤にしない", () => {
  // vercel.json "0,30 0-11,21-23 * * *"（UTC）＝ JST 06:00〜20:30 に30分ごと。本番の cron_run_logs も毎日 20:30 で終わり 06:00 から（12/24〜12/26）
  //   12/26 22:02 の流れの点検で「止まっている 1（最後 12-26 20:30・いつもは30分ごと）」の誤った赤（前の日の 20:30 が今から92分前の時刻に当たった）
  const day = (d: string): CronRun[] => Array.from({ length: 30 }, (_, i) => ({ at: iso(Date.parse(`${d}T21:00:00Z`) - D + i * 30 * 60_000), ok: true })); // JST d の 06:00〜20:30
  const all = ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"].flatMap(day);
  const recent60 = [...all].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  assert.equal(recent60[0].at, "2026-12-26T11:30:00.000Z"); // 12/26 20:30 JST
  const now = Date.parse("2026-12-26T13:02:00Z"); // 12/26 22:02 JST
  assert.equal(needsSameHourProbe(recent60), true);
  const days = sameHourDaysIn(all.map((r) => r.at), sameHourProbeWindows(now, 3));
  assert.equal(days, 0); // 前の日の 21:02〜22:02 JST に回は無い
  assert.equal(cronCadence(recent60, now, { sameHourDays: days }).state, "ok"); // 前は 20:30 の回で stale だった
  assert.equal(cronCadence(recent60, now).state, "ok");
  assert.equal(cronCadence(recent60, Date.parse("2026-12-26T12:00:00Z"), { sameHourDays: 3 }).state, "ok"); // 21:00 JST は最後から30分
  // 守る側: 窓の途中で止まれば今まで通り止まり（12/26 14:00 JST が最後・今は 16:00 JST）
  const upTo14 = all.filter((r) => r.at <= "2026-12-26T05:00:00.000Z");
  const r60 = [...upTo14].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  const noon = Date.parse("2026-12-26T07:00:00Z");
  const dNoon = sameHourDaysIn(upTo14.map((r) => r.at), sameHourProbeWindows(noon, 3));
  assert.equal(dNoon, 3);
  assert.equal(cronCadence(r60, noon, { sameHourDays: dNoon }).state, "stale");
  assert.equal(cronCadence(r60, noon).state, "stale"); // 数えていない時も、前の日の 14:30〜16:00 に回がある＝止まり
  // 守る側: 翌朝の最初の回（06:00）が来ないまま 07:40 になれば止まり（前の日の 06:00〜07:30 に回がある）
  const morning = Date.parse("2026-12-26T22:40:00Z"); // 12/27 07:40 JST
  const dMorning = sameHourDaysIn(all.map((r) => r.at), sameHourProbeWindows(morning, 3));
  assert.equal(dMorning, 3);
  assert.equal(cronCadence(recent60, morning, { sameHourDays: dMorning }).state, "stale");
  assert.equal(cronCadence(recent60, morning).state, "stale");
});
t("実物: situation-grasp（毎日）が 12/12 22:17 で止まり11日＝止まり", () => {
  const runs = Array.from({ length: 12 }, (_, i) => ({ at: iso(Date.parse("2026-12-12T13:17:00Z") - i * D), ok: true }));
  const r = cronCadence(runs, NOW);
  assert.equal(r.state, "stale"); assert.equal(r.everyText, "毎日");
});
t("実物: migrate-schema は毎日→4日ごとに変わった＝新しい間隔で見る（3.6日は動いている）", () => {
  const old = Array.from({ length: 20 }, (_, i) => ({ at: iso(Date.parse("2026-11-20T15:10:00Z") - i * D), ok: true }));
  const recent = [0, 4, 8, 12, 16, 20, 24, 28].map((k) => ({ at: iso(Date.parse("2026-12-19T15:10:00Z") - k * D), ok: true }));
  const r = cronCadence([...recent, ...old], NOW);
  assert.equal(r.everyText, "4日ごと"); assert.equal(r.state, "ok");
});
t("実物: learn-design-thinking（毎日）が32回続けて 401＝落ち続け", () => {
  const r = cronCadence(every(32, D, 3 * H, false), NOW);
  assert.equal(r.state, "failing"); assert.equal(r.failStreak, 32);
});
t("実物: reading-audit-weekly（毎週）が3回続けて時間切れ＝落ち続け・1回だけなら落ち続けでない", () => {
  const w = (fails: number): CronRun[] => Array.from({ length: 8 }, (_, i) => ({ at: iso(Date.parse("2026-12-21T00:40:00Z") - i * 7 * D), ok: i >= fails }));
  assert.equal(cronCadence(w(3), NOW).state, "failing");
  const one = cronCadence(w(1), NOW);
  assert.equal(one.state, "ok"); assert.equal(one.everyText, "7日ごと");
});
t("毎分の仕事は3回続けて落ちたら落ち続け（2回はまだ）", () => {
  const runs = every(60, 60_000, 60_000);
  assert.equal(cronCadence([{ ...runs[0], ok: false }, { ...runs[1], ok: false }, ...runs.slice(2)], NOW).state, "ok");
  assert.equal(cronCadence([{ ...runs[0], ok: false }, { ...runs[1], ok: false }, { ...runs[2], ok: false }, ...runs.slice(3)], NOW).state, "failing");
});
t("実物: weekly-learning（日曜に30分おきに4回）を「30分ごと」と取り違えない＝週の仕事として見る", () => {
  const runs: CronRun[] = Array.from({ length: 15 }, (_, w) => [0, 1, 2, 3].map((k) => ({ at: iso(Date.parse("2026-12-21T04:30:00Z") - w * 7 * D - k * 30 * 60_000), ok: true }))).flat();
  const r = cronCadence(runs, NOW);
  assert.equal(r.state, "ok"); assert.equal(r.everyText, "7日ごと");
});
t("実物: keep-warm（込む時だけ記録・昼の間が最大2時間）を静かな91分で赤にしない・200分なら止まり", () => {
  const cyc = [10, 10, 30, 40, 80, 120].map((x) => x * 60_000);
  const kw = (lastAgo: number): CronRun[] => { const out: CronRun[] = []; let t0 = NOW - lastAgo; for (let i = 0; i < 60; i++) { out.push({ at: iso(t0), ok: true }); t0 -= cyc[i % cyc.length]; } return out; };
  assert.equal(cronCadence(kw(91 * 60_000), NOW).state, "ok");
  assert.equal(cronCadence(kw(200 * 60_000), NOW).state, "stale");
});
t("30日より前に止まった物は退いた扱い・3回に足りない物は数えない", () => {
  assert.equal(cronCadence(every(10, D, 40 * D), NOW).state, "retired");
  assert.equal(cronCadence(every(2, D, 0), NOW).state, "few");
});
// ── 上限の手前で走る cron（2026-12-31 統括役 #2165・12/31 13:50 の本番の cron_run_logs の秒の形・名前と秒だけ）──
t("実物（12/31）: 14日の一番長い回が上限の 85% 以上か、7日に止められた回があれば拾う・並びは止められた数→割合→名前", () => {
  const N = Date.parse("2026-12-31T04:40:00Z"); // 12/31 13:40 JST
  const run = (agoH: number, sec: number | null, ok = sec != null): CronRun => ({ at: iso(N - agoH * H), ok, sec });
  const jobs = [
    { name: "update-knowledge", runs: [run(26, 54.5), run(50, 48.0)] }, // 上限 60 の 91%
    { name: "auto-property-search", runs: [run(3.7, null, false), run(21.7, null, false), run(27.7, 57.3), run(45.7, 51.4)] }, // 96%・止められた 2
    { name: "property-search-knowledge", runs: [run(81.3, 287.5), run(249.3, 225.8)] }, // 上限 300 の 96%
    { name: "kb-eval", runs: [run(80.5, null, false), run(248.5, 249.0)] }, // 83% だが止められた 1
    { name: "brain-sweep", runs: [run(0.1, 48.3), run(400, 118.6)] }, // 14日より前の長い回（99%）は見ない
    { name: "self-improve", runs: [run(10, 1417.6)] }, // 手元の台本＝上限が分からない（見ない）
    { name: "old-killed", runs: [run(8 * 24, null, false)] }, // 8日前に止められた＝7日の外
    { name: "legacy", runs: [{ at: iso(N - H), ok: false }] }, // 秒の欄の無い前の読み＝止められたか分からない（数えない）
    { name: "running", runs: [run(0.2, null, true)] }, // 30分までの終わりの無い回＝まだ走っている
  ];
  const limits = { "update-knowledge": 60, "auto-property-search": 60, "property-search-knowledge": 300, "kb-eval": 300, "brain-sweep": 120, "old-killed": 60, legacy: 60, running: 60 };
  const rows = cronNearLimit(jobs, limits, N);
  assert.deepEqual(rows.map((r) => r.name), ["auto-property-search", "kb-eval", "property-search-knowledge", "update-knowledge"]);
  assert.deepEqual(rows[0], { name: "auto-property-search", limitSec: 60, longestSec: 57.3, pct: 96, killed7d: 2, lastKilledAt: iso(N - 3.7 * H) });
  assert.deepEqual([rows[1].pct, rows[1].killed7d, rows[2].pct, rows[2].killed7d, rows[3].pct], [83, 1, 96, 0, 91]);
  assert.equal(CRON_NEAR_LIMIT_PCT, 85);
  // 線を 95% にすれば 91% は外れる
  assert.deepEqual(cronNearLimit(jobs, limits, N, { pct: 95 }).map((r) => r.name), ["auto-property-search", "kb-eval", "property-search-knowledge"]);
  // 直し済みの印より前に止められた回は数えない（割合は今の上限で見る＝上限が 60 のままなら 96% で残る・300 に上げれば外れる）
  const fixedAt = { "auto-property-search": N - 3 * H, "kb-eval": N - H };
  const fx = cronNearLimit(jobs, limits, N, { fixedAt });
  assert.deepEqual(fx.find((r) => r.name === "auto-property-search"), { name: "auto-property-search", limitSec: 60, longestSec: 57.3, pct: 96, killed7d: 0, lastKilledAt: null });
  assert.ok(!fx.some((r) => r.name === "kb-eval"), "83% で止められた回が印より前だけ＝外れる");
  assert.ok(!cronNearLimit(jobs, { ...limits, "auto-property-search": 300 }, N, { fixedAt }).some((r) => r.name === "auto-property-search"));
  // 上限が 0・数でない・無い名前は見ない／先の時刻の回（時計のずれ）は止められた数に入れない
  assert.deepEqual(cronNearLimit([{ name: "x", runs: [run(1, 100)] }], { x: 0 }, N), []);
  assert.deepEqual(cronNearLimit([{ name: "x", runs: [run(1, 100)] }], { x: Number.NaN }, N), []);
  assert.deepEqual(cronNearLimit([{ name: "x", runs: [run(1, 100)] }], {}, N), []);
  assert.deepEqual(cronNearLimit([{ name: "x", runs: [run(-1, null, false)] }], { x: 60 }, N), []);
});

// ── 記録の無い cron（12/23 の実物: 99本のうち7本）──
t("vercel.json の path の最後の区切りが記録の名に無い物だけ", () => {
  assert.deepEqual(
    unloggedCrons(["/api/send-scheduled-messages", "/api/cron/brain-sweep", "/api/admin/bulk-judge-knowledge?x=1", "/api/cron/brain-sweep"], ["brain-sweep"]),
    ["/api/admin/bulk-judge-knowledge", "/api/send-scheduled-messages"],
  );
});

// ── 赤い行を台帳に（取りこぼさない・緑で閉じる）──
const res = (id: string, state: FlowResult["state"], label = `行 ${id}`): FlowResult => ({ id, label, state, why: `理由 ${id}`, owner: "統括役", next: `次 ${id}` });
const must = (id: string) => `must ${id}`;
t("赤で開いた行が無い物を作る・題は毎朝の自己改善と同じ形", () => {
  const p = planFlowLedger([res("a", "bad"), res("b", "ok"), res("c", "unknown")], [], must);
  assert.deepEqual(p.create.map((c) => [c.flowId, c.title, c.must]), [["a", `${FLOW_LEDGER_PREFIX}行 a`, "must a"]]);
  assert.deepEqual(p.close, []);
});
t("赤で開いた行があれば作らない・触れない（更新の時刻を動かさない）", () => {
  const p = planFlowLedger([res("a", "bad")], [{ id: 10, title: `${FLOW_LEDGER_PREFIX}行 a`, stage: "building" }], must);
  assert.deepEqual(p, { create: [], close: [], linked: [] });
});
t("緑に戻ったら開いた行を done で閉じる・？の時は閉じない", () => {
  const ledger = [{ id: 10, title: `${FLOW_LEDGER_PREFIX}行 a`, stage: "todo" }, { id: 11, title: `${FLOW_LEDGER_PREFIX}行 c`, stage: "todo" }];
  const p = planFlowLedger([res("a", "ok"), res("c", "unknown")], ledger, must);
  assert.deepEqual(p.close.map((c) => [c.ledgerId, c.stage]), [[10, "done"]]);
});
// 12/24 W2（#1648）: 赤い行が数を作る作業の行（ledgerItem）を持つ時
t("赤で数を作る作業の行が開いていれば作らずに結ぶ・閉じていれば・読めなければ今まで通り作る・緑でもその行は閉じない", () => {
  const r = { ...res("a", "bad"), ledgerItem: 1588 };
  assert.deepEqual(planFlowLedger([r], [{ id: 1588, title: "判断に使えない試験を積む前に止める", stage: "building" }], must), { create: [], close: [], linked: [{ flowId: "a", ledgerId: 1588 }] });
  assert.equal(planFlowLedger([r], [{ id: 1588, title: "x", stage: "done" }], must).create.length, 1);
  assert.equal(planFlowLedger([r], [], must).create.length, 1);
  assert.deepEqual(planFlowLedger([{ ...r, state: "ok" }], [{ id: 1588, title: "x", stage: "building" }], must).close, [], "題が流れの点検の物でない行は閉じない");
  assert.deepEqual(planFlowLedger([r], [{ id: 10, title: `${FLOW_LEDGER_PREFIX}行 a`, stage: "todo" }, { id: 1588, title: "x", stage: "building" }], must), { create: [], close: [], linked: [] }, "流れの点検の行が開いていればそのまま");
});
t("閉じた後にまた赤＝新しい行（再発が見える）", () => {
  const p = planFlowLedger([res("a", "bad")], [{ id: 10, title: `${FLOW_LEDGER_PREFIX}行 a`, stage: "done" }], must);
  assert.equal(p.create.length, 1);
});
t("正本の行の名を変えた・消した古い題の開いた行は dropped で閉じる・他の題の台帳には触れない", () => {
  const ledger = [{ id: 12, title: `${FLOW_LEDGER_PREFIX}昔の名`, stage: "todo" }, { id: 13, title: "【決定】別の作業", stage: "todo" }];
  const p = planFlowLedger([res("a", "ok")], ledger, must);
  assert.deepEqual(p.close.map((c) => [c.ledgerId, c.stage]), [[12, "dropped"]]);
});

// ── 緑で閉じる時の next_step（2026-12-31 統括役・作業員W2 の #1874 の見つけ「結びが丸ごと書き換える」と同じ型）──
t("閉じる時は前の next_step を1字も消さず、閉じた印を頭の【線】の下（線が無ければ頭）に1行足す", () => {
  assert.equal(FLOW_LINE_MARK, LINE_MARK, "close-line の線の印と同じ字");
  const stamp = "点検で緑に戻った（2027-01-01T01:05Z）: 上限の読めた cron 91本は…";
  // 12/31 の #2165 の形: 直し済みの印・原因の行・頭は線でない
  const p1 = "直し済み: auto-property-search b1ee67573 12/31 21:45（01/01 10:00 の回で見る）\n[12/31 13:37 統括役] 原因: 上限 60 で4回止められた\n見つけた時: …";
  assert.equal(closeNextStep(p1, stamp), `${stamp}\n${p1}`);
  // 頭が【線】の行: 線の行は頭のまま（close-line が頭の線を読む）・印はその下
  const p2 = "【線】毎朝の grasp-hit で辞書に無い札 0 の朝が2朝続く\n[12/31 14:04 作業員W2] 案B 521763060";
  assert.equal(closeNextStep(p2, stamp), `【線】毎朝の grasp-hit で辞書に無い札 0 の朝が2朝続く\n${stamp}\n[12/31 14:04 作業員W2] 案B 521763060`);
  assert.equal(closeNextStep("【線】だけの1行", stamp), `【線】だけの1行\n${stamp}`);
  // 空・null は印だけ／長い前の字（2000字より長い）は切らない・切るのは足す1行だけ
  assert.equal(closeNextStep(null, stamp), stamp); assert.equal(closeNextStep("  ", stamp), stamp);
  const long = "x".repeat(9433);
  assert.equal(closeNextStep(long, stamp).length, stamp.length + 1 + 9433);
  assert.equal(closeNextStep(long, "y".repeat(3000)).length, 2000 + 1 + 9433);
  // 点検の台本は閉じる時にこの関数を通す（前の「丸ごと置き換え」の字が残っていない）・前の字を読めない時は next_step に触らない
  const src = readFileSync(join(__dirname, "..", "..", "check-improve-flow.ts"), "utf8");
  assert.ok(src.includes("next_step: closeNextStep(prevNext.get(c.ledgerId), stampText)"), "閉じる時に closeNextStep を通す");
  assert.ok(src.includes("...(prevRead ? { next_step:"), "前の字を読めない時は next_step に触らない");
  assert.ok(!/update\(\{ stage: c\.stage, done_at: iso, next_step: \(c\.stage === "done"/.test(src), "丸ごと置き換える前の書き方が残っている");
});

// ── 理由の無い dropped（12/23 の実物 #1433・#1432）と work_log の棚卸し ──
t("実物: 次の一手の文を残したまま・空のまま dropped＝理由なし。blocker・置き換え先・KB があれば理由あり", () => {
  const rows = [
    { id: 1433, blocker: "", next_step: "17番を1番ずつ両側から読む→根本の3つで束ねる→入口から直す（スイッチ既定 off）" },
    { id: 1432, blocker: null, next_step: "" },
    { id: 1, blocker: "竹内さんの決めで不要", next_step: "" },
    { id: 2, blocker: "", next_step: "→ #1440 に置き換えた" },
    { id: 3, blocker: "", next_step: "KB a42e7458 の決めで外れの表に吸収" },
  ];
  assert.deepEqual(droppedWithoutReason(rows).map((r) => r.id), [1433, 1432]);
});
t("棚卸し: 台帳が閉じた作業は閉じる（on・done→done／理由ありの dropped→stopped）・理由なしの dropped は閉じずに review・開いた台帳には触れない", () => {
  const threads = [{ task: "A", status: "progress" }, { task: "B", status: "started" }, { task: "C", status: "progress" }, { task: "D", status: "progress" }, { task: "E", status: "done" }, { task: "F", status: "progress" }];
  const ledger = [
    { id: 1, stage: "on", work_log_task: "A", title: "a" },
    { id: 2, stage: "dropped", work_log_task: "B", title: "b", blocker: "重なり→#9", next_step: "" },
    { id: 3, stage: "dropped", work_log_task: "C", title: "c", blocker: "", next_step: "17番を読む→束ねる" },
    { id: 4, stage: "building", work_log_task: "D", title: "d" },
    { id: 5, stage: "done", work_log_task: "E", title: "e" },
    { id: 6, stage: "done", work_log_task: "F", title: "f" }, { id: 7, stage: "todo", work_log_task: "F", title: "f2" },
  ];
  assert.deepEqual(sweepPlan(threads, ledger).map((p) => [p.task, p.status]), [["A", "done"], ["B", "stopped"], ["C", "review"]]);
});

t("実物: 竹内さんの頼みを確認なしで閉じた行（#1446 の17行・e5927f92）を見つける・答えの印があれば閉じてよい・頼みでない行は見ない", () => {
  const rows = [
    { id: 19, origin: "owner_request", title: "試験の効率・質・費用（11/05 竹内さん）", blocker: null, next_step: "KB a42e7458（12/23 竹内さんの決定）で置き換わった" },
    { id: 215, origin: null, title: "11/13 竹内さんの指示: 文の重点を上げる", blocker: null, next_step: "→ #1434" },
    { id: 505, origin: "owner_request", title: "足りていない土台を入れる", blocker: null, next_step: "竹内さんの答え（確認事項 1a2b3c4d）で閉じる" },
    { id: 1366, origin: "found_gap", title: "古い境目の行", blocker: null, next_step: "→ #1434 に統合" },
    { id: 70, origin: "meeting", title: "推す点の数を場面で", blocker: "竹内さんに確認した（12/24）", next_step: null },
  ];
  assert.deepEqual(ownerDroppedUnconfirmed(rows).map((r) => r.id), [19, 215]);
  // 12/11 の実物: 竹内さん「11件やめた扱いで大丈夫」・決定 No.18 を取りやめ＝確認あり。数の話の「竹内さんの番」「竹内さんが 91%残し」は頼みでない
  const more = [
    { id: 88, origin: "built_off", title: "VIEWING_CONFIRMED_ACK_WAIT（既定 off）: 竹内さん「お客さんからスタンプきたら締まっている」", blocker: null, next_step: " ／12/11 竹内さん「11件やめた扱いで大丈夫」（作業員D の振り分け③・統括役）" },
    { id: 22, origin: "built_off", title: "VIEWING_BEFORE_DETAIL（既定 off）: 作業員6（竹内さんの決定 No.18", blocker: null, next_step: "KB 9b013637（12/05 決定 No.18 を取りやめ・1行は入れない）で off" },
    { id: 87, origin: "built_off", title: "BRAIN_DEEP_RECHECK（既定 off）: 竹内さんの番 680", blocker: "12/10 統括役 確かな悪化1", next_step: null },
    { id: 140, origin: "built_off", title: "RECOMMEND_APPEAL_POINTS（既定 off）: 竹内さんが 91%残し", blocker: null, next_step: "dropped（12/10 統括役 1か月動かず）" },
    { id: 804, origin: null, title: "【最優先 11/27 竹内さん】お客様の状況を細分化", blocker: null, next_step: "やらない（W1 の棚卸し）: 置き換え #1434" },
    { id: 388, origin: "built_off", title: "COMPANY_FACT_PAYMENT_LUMP（既定 off）: 竹内さん「初期費用はカード」", blocker: null, next_step: "中身は竹内さんの決定 11/29（KB 380bc8eb）" },
  ];
  assert.deepEqual(ownerDroppedUnconfirmed(more).map((r) => r.id), [804, 388]);
  const threads = [{ task: "T19", status: "progress" }, { task: "T505", status: "progress" }];
  const ledger = [{ id: 19, stage: "dropped", work_log_task: "T19", title: rows[0].title, origin: "owner_request", blocker: null, next_step: rows[0].next_step }, { id: 505, stage: "dropped", work_log_task: "T505", title: rows[2].title, origin: "owner_request", blocker: null, next_step: rows[2].next_step }];
  assert.deepEqual(sweepPlan(threads, ledger).map((p) => [p.task, p.status]), [["T19", "review"], ["T505", "stopped"]]);
});
// 2026-12-23 統括役: 台帳の道具で止める段にした時の理由が、点検の読む欄（blocker）に入る（--note が出来事の記録にしか残らず赤になった #1156 の型）
t("道具の dropped の --note は理由の欄に写り、点検は理由ありと読む（竹内さんの答えも確認の印として読める）", () => {
  const b1 = stopReasonBlocker("dropped", "置き換わり: #1443 が持つ", "", null);
  assert.equal(b1, "置き換わり: #1443 が持つ");
  assert.deepEqual(droppedWithoutReason([{ blocker: b1, next_step: "" }]), []);
  const b2 = stopReasonBlocker("dropped", "竹内さんの答え 12/12「2つとも閉じる」", "", "");
  assert.deepEqual(ownerDroppedUnconfirmed([{ origin: "owner_request", title: "x", blocker: b2, next_step: null }]), []);
  // 今の理由の欄は上書きしない・--blocker が先・進む段（todo・on）では写さない・空の note は写さない
  assert.equal(stopReasonBlocker("dropped", "新しい理由", "", "前からの理由"), null);
  assert.equal(stopReasonBlocker("dropped", "note", "明示の理由", "前からの理由"), "明示の理由");
  assert.equal(stopReasonBlocker("todo", "拾い直し", "", null), null);
  assert.equal(stopReasonBlocker("waiting_owner", "確認事項 f447b972 で竹内さんに確認", "", null), "確認事項 f447b972 で竹内さんに確認");
  assert.equal(stopReasonBlocker("blocked", "  ", "", null), null);
});
// 12/24 W2（#1625）: 毎朝の自己改善の節の落ち（self-improve の catch が出す行の形は実物から）
t("落ちた節の名前を行から拾う（「- 名前: 失敗（」「読めない（」「止まった（」・🔴・字下げ・### 芯:）", () => {
  const lines = [
    "# 自己改善の統括 毎朝の1枚（2026-12-23 の分）", "### 試験（前の24時間に走った回・exam_runs）", "- 本 1・費用 $2.29（回の記録の額＝照らし）・確かな悪化のあった本 0",
    "- 条件の読み残し: 失敗（statement timeout）", "- 🔴 Vercel の今月: 読めない（vercel usage が 401）", "  - 受け持ち表の抜け: 失敗（ENOENT）",
    "### 芯: 仕組みの点検（止まった: timeout）", "- 学びの葉の印: 止まった（読めない）", "- AIX のボタン・ピッカー（竹内さん vs ブレイン）: 読めない（x）",
    "- 条件の読み残し: 失敗（2回目）", "- 試験の費用（昨日・実際）: $0.37（回の記録を読めない＝判断に使えた回は出せない）", "- 台帳が読めない: permission denied", "- ⚠ 試験の効率の数が古い（12-21）",
  ];
  assert.deepEqual(sectionFailsOfLines(lines), ["条件の読み残し", "Vercel の今月", "受け持ち表の抜け", "仕組みの点検", "学びの葉の印", "AIX のボタン・ピッカー（竹内さん vs ブレイン）"]);
  assert.deepEqual(sectionFailsOfLines(["- API の費用（昨日・控えの差）: 合計 $17.99", "### API の費用（控え quality_daily の budget:month_sums）"]), []);
});
t("2回続けて落ちた節だけ（新しい順に並べ直す・残していない回は数えない・2回に足りなければ判定しない）", () => {
  const runs = [
    { at: "2026-12-23T21:30:00Z", fails: ["API の使用額を読めない", "晩の空き枠を出せない"] },
    { at: "2026-12-24T21:30:00Z", fails: ["API の使用額を読めない"] },
    { at: "2026-12-22T21:30:00Z", fails: null },
  ];
  const s = sectionFailStreak(runs, 2);
  assert.deepEqual(s.names, ["API の使用額を読めない"]);
  assert.equal(s.measured, 2);
  assert.equal(s.lastAt, "2026-12-24T21:30:00Z");
  assert.equal(s.lastFails, 1);
  assert.deepEqual(sectionFailStreak([{ at: "2026-12-24T21:30:00Z", fails: ["x"] }, { at: "2026-12-23T21:30:00Z", fails: null }], 2), { names: [], measured: 1, lastAt: "2026-12-24T21:30:00Z", lastFails: 1 });
  assert.deepEqual(sectionFailStreak([{ at: "2026-12-24T21:30:00Z", fails: ["x"] }, { at: "2026-12-23T21:30:00Z", fails: [] }], 2).names, []);
});
// ── 今の作業員と最後の動き（2026-12-25 作業員W1・台帳 #1701 (ii)・統括役 12/25 10:07: 名は normalizeActor で1つに） ──
t("作業員: 台帳の「W1」と work_log の「作業員W1」は同じ人・最後の動きは work_log と台帳の新しい方・統括役は数えない・台帳だけの名は数えない", () => {
  const lr = (id: number, owner: string, ageH: number, stage = "building"): LedgerRow => ({ id, stage, priority: 1, owner, updatedAt: iso(NOW - ageH * H), title: `作り物 ${id}` });
  const recent = [
    { actor: "作業員W1", created_at: iso(NOW - 5 * H) }, { actor: "作業員W1", created_at: iso(NOW - 1 * H) }, { actor: "作業員W1", created_at: iso(NOW - 9 * H) },
    { actor: "W2", created_at: iso(NOW - 8 * H) }, { actor: "作業員 W2", created_at: iso(NOW - 30 * H) },
    { actor: "統括役（棚卸し）", created_at: iso(NOW - 0.5 * H) }, { actor: "session", created_at: iso(NOW - 2 * H) },
  ];
  const ledger = [lr(1, "W1", 20), lr(2, "作業員W1", 3, "testing"), lr(3, "作業員W2", 7), lr(4, "統括役", 1), lr(5, "作業員A", 0.2), lr(6, "作業員W1・統括役", 40), lr(7, "作業員W2", 0.1, "waiting_owner")];
  const w = workersOf(recent, ledger);
  assert.deepEqual(w, [
    { name: "作業員W1", building: 3, lastMoveAt: iso(NOW - 1 * H) }, // 「W1」「作業員W1」「作業員W1・統括役」の3行・work_log の 1時間前が台帳の 3時間前より新しい
    { name: "作業員W2", building: 1, lastMoveAt: iso(NOW - 7 * H) }, // work_log は「W2」「作業員 W2」の 8時間前が一番新しい・台帳の 7時間前の方が新しい・waiting_owner は数えない
  ]);
  // 自己点検: 前の完全一致（台帳の持ち主＝work_log の名の文字そのまま・統括役のある欄は行ごと外す）だと「W1」の行と「W2」の名を落とす
  const exact = (rs: typeof recent, ls: LedgerRow[]) => {
    const active = new Set(rs.map((r) => String(r.actor)));
    const mine = ls.filter((r) => (r.stage === "building" || r.stage === "testing") && r.owner && !/統括役/.test(r.owner));
    return [...new Set(mine.filter((r) => active.has(r.owner!)).map((r) => r.owner!))].sort().map((name) => ({ name, building: mine.filter((r) => r.owner === name).length }));
  };
  assert.deepEqual(exact(recent, ledger), [{ name: "作業員W1", building: 1 }], "作り物が前の不具合（W1 の行・W2 の名が落ちる）を再現する");
  assert.deepEqual(workersOf([], ledger), [], "3日に work_log の無い名は台帳に行があっても数えない（12/23 の作業員A）");
  assert.deepEqual(workersOf([{ actor: "作業員W1", created_at: null }, { actor: "作業員W1", created_at: "壊れた時刻" }], [lr(1, "作業員W1", 2)]), [{ name: "作業員W1", building: 1, lastMoveAt: iso(NOW - 2 * H) }], "時刻の読めない行は今いる印だけ（最後の動きは台帳）");
  assert.deepEqual(workersOf([{ actor: "作業員W1", created_at: iso(NOW - H) }], [{ ...lr(1, "作業員W1", 2), updatedAt: "" }]), [{ name: "作業員W1", building: 1, lastMoveAt: iso(NOW - H) }], "台帳の更新の時刻が空でも work_log の時刻");
});
// ── 物差しの族ごとの黙った止まり（2026-12-24 W2・KB 9e0ef8e5）。日の並びは 12/24 朝の本番の quality_daily の形（族の名と書かれた日だけ） ──
{
  const span = (a: string, b: string) => { const out: string[] = []; for (let d = Date.parse(`${a}T00:00:00Z`); d <= Date.parse(`${b}T00:00:00Z`); d += D) out.push(iso(d).slice(0, 10)); return out; };
  const REF = "2026-12-23"; // JST 12/24 朝に見る＝昨日
  const RUNNERS = { nightPaths: ["scripts/root-cause-diff.ts"], runnerSrc: 'runTsx(["scripts/image-field-fill-daily.ts", "--write"]);\n// 数えは夜の scripts/audit-brain-direction-loss.ts（コメントの言及は流れ先にしない）', cronNames: ["search-audit-daily", "rollout-watch"] };
  const W = (src: string) => writerWhereOf(src, RUNNERS);
  const DAYS = {
    route: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-23", "2026-12-24"], // 12/14〜22 は鍵が消えて全部止まった→12/23 に戻った
    brain_dir_loss: ["2026-12-10"], // 晩の一覧に入れ忘れ（12/10 の手の1回だけ）
    cost: [...span("2026-11-25", "2026-12-07"), "2026-12-11"], // 毎朝の self-improve が書いていたのに 12/11 で止まった
    pro_search_miss: ["2026-12-08", ...span("2026-12-10", "2026-12-17"), "2026-12-20"], // 検索0回の日は書かない
    image_mismatch: ["2026-12-08", "2026-12-10"],
    watch: ["2026-12-24"],
    weekly: ["2026-12-06", "2026-12-13", "2026-12-20"],
    old: ["2026-11-10", "2026-11-11", "2026-11-12", "2026-11-20"],
    every2: ["2026-12-11", "2026-12-13", "2026-12-15", "2026-12-17", "2026-12-19"],
  };
  const WR = { brain_dir_loss: W("scripts/audit-brain-direction-loss.ts"), cost: W("scripts/self-improve.ts"), image_mismatch: W("scripts/image-field-fill-daily.ts"), pro_search_miss: W("cron/search-audit-daily") };
  const by = (xs: ReturnType<typeof familyStalls>) => Object.fromEntries(xs.map((x) => [x.family, x.state]));
  t("12/24 朝の実物: 毎日の族が3日書かれず止まり・一度きりで流れ先の無い書き手は赤・止まって戻った族と今日だけの族は緑", () => {
    const s = by(familyStalls(DAYS, REF, { writers: WR }));
    assert.equal(s.route, "ok"); // 12/14〜22 に抜けても 12/23 に戻った
    assert.equal(s.cost, "stalled");
    assert.equal(s.brain_dir_loss, "once_unscheduled");
    assert.equal(s.watch, "ok"); // 今日だけ＝まだ間隔が無い
    assert.equal(s.image_mismatch, "once"); // 2日だけ・書き手は朝の自己改善から流れる＝赤にしない
    assert.equal(s.pro_search_miss, "ok"); // 書く物が無い日は書かない族＝7日まで待つ
    assert.equal(s.weekly, "ok"); // 毎週＝15日まで待つ
    assert.equal(s.every2, "ok"); // 2日ごとで最後 12/19＝4日の抜け（5日まで待つ・境は下の試験）
    assert.equal(s.old, "retired"); // 30日より前に止まった
  });
  t("境: 毎日の族は2日の抜けは緑・3日で赤／2日ごとの族は4日は緑・5日で赤", () => {
    const daily = { d: span("2026-12-10", "2026-12-20") };
    assert.equal(familyStalls(daily, "2026-12-22")[0].state, "ok");
    assert.equal(familyStalls(daily, "2026-12-23")[0].state, "stalled");
    const e2 = { e: ["2026-12-11", "2026-12-13", "2026-12-15", "2026-12-17", "2026-12-19"] };
    assert.equal(familyStalls(e2, "2026-12-23")[0].state, "ok");
    assert.equal(familyStalls(e2, "2026-12-24")[0].state, "stalled");
  });
  t("退く: 30日は止まり・31日で退いた／わざと止めた族（理由つき）は退いた", () => {
    const d = { d: span("2026-11-01", "2026-11-22") };
    assert.equal(familyStalls(d, "2026-12-22")[0].state, "stalled");
    assert.equal(familyStalls(d, "2026-12-23")[0].state, "retired");
    const r = familyStalls({ cost: DAYS.cost }, REF, { retired: { cost: "12/24 名を cost2: に替えた" } })[0];
    assert.equal(r.state, "retired"); assert.ok(r.note?.includes("替えた"));
  });
  t("書く物が無い日は書かない族: 待つ日数を超えたら赤", () => {
    assert.equal(familyStalls({ pro_search_miss: DAYS.pro_search_miss }, "2026-12-27")[0].state, "ok");
    assert.equal(familyStalls({ pro_search_miss: DAYS.pro_search_miss }, "2026-12-28")[0].state, "stalled");
    // 2027-01-01 統括役（#2190 ③・#2187）: 拡張の速さ（ext:*）は送信の秒のある日だけ書く＝12/31 の朝の「12/28 から3日」は止まりでない・7日を越えたら止まり
    const EXT = ["2026-12-23", "2026-12-27", "2026-12-28"];
    assert.equal(familyStalls({ ext: EXT }, "2026-12-31", { conditional: {} })[0].state, "stalled", "表に無ければ前の赤（3日）");
    assert.equal(familyStalls({ ext: EXT }, "2026-12-31")[0].state, "ok");
    assert.equal(familyStalls({ ext: EXT }, "2027-01-04")[0].state, "ok", "7日まで待つ");
    assert.equal(familyStalls({ ext: EXT }, "2027-01-05")[0].state, "stalled", "8日で止まり");
  });
  // 2026-12-27 統括役（#1888・朝の1枚の「estimate 最後 12-23」）: 見積の族は竹内さんが物件を押した見積書の AIX が14日の窓に無いと書かない＝14日まで待つ。
  //   DB の実物: 12/10・11・12・23 の4行（全部 100%）＝別の AIX に取り違えがあった日だけ書かれていた → audit-property-map が取り違え0の日も prodMixups を書く形に直した
  t("見積の族: 書く物が無い日は14日まで待つ・取り違え0の日も prodMixups を書く", () => {
    const est = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-23"];
    assert.equal(familyStalls({ estimate: est }, "2026-12-27")[0].state, "ok");
    assert.equal(familyStalls({ estimate: est }, "2027-01-06")[0].state, "ok");
    assert.equal(familyStalls({ estimate: est }, "2027-01-07")[0].state, "stalled");
    const src = readFileSync(join(__dirname, "..", "..", "audit-property-map.ts"), "utf8");
    assert.ok(!src.includes('includes("--write") && miss)'), "取り違えのある日だけ書く形が残っている");
    assert.ok(src.includes("writeFileSync(f, JSON.stringify({ ...j, prodMixups: by }, null, 1));"));
  });
  t("一度きりの族: 書き手が晩の一覧に入れば赤でない（12/24 に一覧へ足した後の形）", () => {
    const w = writerWhereOf("scripts/audit-brain-direction-loss.ts", { ...RUNNERS, nightPaths: [...RUNNERS.nightPaths, "scripts/audit-brain-direction-loss.ts"] });
    assert.equal(w.where, "night");
    assert.equal(familyStalls({ brain_dir_loss: ["2026-12-10"] }, REF, { writers: { brain_dir_loss: w } })[0].state, "once");
    assert.equal(familyStalls({ brain_dir_loss: ["2026-12-10"] }, REF)[0].state, "once"); // 書き手が分からない時も赤にしない
  });
  t("新しい族: 書いて2日までは、流れ先の無い書き手でも緑（3日の門の前）", () => {
    const none = { fresh: { source: "scripts/new-audit.ts", where: "none" as const } };
    assert.equal(familyStalls({ fresh: ["2026-12-21"] }, REF, { writers: none })[0].state, "ok");
    assert.equal(familyStalls({ fresh: ["2026-12-20"] }, REF, { writers: none })[0].state, "once_unscheduled");
  });
  t("書き手の流れ先: 晩の一覧・引用符つきの道・cron の名・どこにも無い・分からない", () => {
    assert.equal(W("scripts/root-cause-diff.ts").where, "night");
    assert.equal(W("scripts/image-field-fill-daily.ts").where, "runner");
    assert.equal(W("scripts/self-improve.ts").where, "runner");
    assert.equal(W("scripts/audit-brain-direction-loss.ts").where, "none"); // コメントの言及は数えない
    assert.equal(W("scripts/audit-final-check-health.ts（最終チェックの健康）").where, "none"); // 説明つきの source
    assert.equal(W("cron/search-audit-daily").where, "cron");
    assert.equal(W("app/api/cron/rollout-watch").where, "cron"); // .ts の無い route の道も cron の名（最後の区切り）で見る
    assert.equal(W("audit-ext-speed-daily").where, "unknown");
    assert.equal(W("scripts/lib/cond-unread-daily.ts").where, "unknown"); // lib は呼ぶ所が分からない
    assert.equal(writerWhereOf(null, RUNNERS).where, "unknown");
  });
  t("控えと合わせる: 日は重ねない・45日より前は捨てる・形の悪い日は捨てる", () => {
    const m = mergeFamilyDays({ a: ["2026-11-01", "2026-12-01", "x"], b: ["2026-12-20"] }, { a: ["2026-12-01", "2026-12-22"], c: ["2026-12-23"] }, "2026-12-23");
    assert.deepEqual(m, { a: ["2026-12-01", "2026-12-22"], b: ["2026-12-20"], c: ["2026-12-23"] });
    assert.deepEqual(mergeFamilyDays(null, {}, REF), {});
  });
  t("並び: 止まり→一度きりで流れ先なし→一度きり→緑→退いた・同じなら抜けの長い順", () => {
    const xs = familyStalls(DAYS, REF, { writers: WR }).map((x) => x.state);
    const rank = ["stalled", "once_unscheduled", "once", "ok", "retired"];
    assert.ok(xs.every((s, i) => i === 0 || rank.indexOf(xs[i - 1]) <= rank.indexOf(s)));
    assert.equal(familyStalls(DAYS, REF, { writers: WR })[0].family, "cost"); // 止まりの中で抜けが一番長い
  });
}
// ── 統括役の OK 待ちの止まり（2027-01-01 統括役・#2190 ②・KB 0145d1dc・01/01 の本番の台帳の実物の行で）──
{
  const N0 = Date.parse("2026-12-31T03:00:00Z"); // JST 12/31 12:00（#2002 が待ちのまま 35時間目）
  const W2002 = [
    "【線】（作業員W2 の案・12/29 23:58）本番の数が届いたら閉じる",
    "[12/30 01:13 作業員W2（LLM 0・push していない）] 段を testing に（統括役 12/30 1時台「段のそろえ・1人1つの守り」＝今作っているのは #2081 (d)）。ここまで済み: LLM の見込み（約81回・上限 0.30 ドル・統括役の OK 待ち）。待つ物: 束が main に入り本番の朝の grasp:substate の数が出ること・② の OK（統括役）。続きはここから: OK の後に",
    "[12/29 22:16 作業員W2（LLM 0・push していない）] ② の数え。LLM の見込み（統括役の OK 待ち・まだ回していない）",
    "[12/28 15時台 統括役・見回り（1人1つ・W2 は #2025 へ）] ここまで済み: (a) お客様が黙った時の枝",
  ].join("\n");
  const ANSWER_0155 = "[01/01 01:55 統括役] ② の OK を出す（12/30 から統括役の OK 待ちで止めていた＝統括役の見落とし）。形: 別に回さず";
  const rowOf = (id: number, next_step: string, stage = "testing", owner = "作業員W2") => ({ id, stage, owner, title: `行 ${id}`, next_step });
  const md = (ms: number) => new Date(ms + 9 * H).toISOString().slice(0, 16);

  t("時刻付きの行だけを読む: [MM/DD HH:MM 名]・[MM/DD H時台 名]・【MM/DD H時半 名】・前の空白・時刻の無い行と括弧の無い時刻は読まない", () => {
    const ls = stampedLines(["【線】…", "[12/30 01:13 作業員W2（LLM 0）] a", "時刻の無い古い文（統括役に聞く）", " [12/25 08:25 統括役] b", "[12/28 15時台 統括役・見回り] c", "【12/25 14時半 W1】d", "12/24 21時 追記: 括弧の無い時刻"].join("\n"), N0);
    assert.deepEqual(ls.map((l) => [md(l.atMs), l.actor.slice(0, 5)]), [["2026-12-30T01:13", "作業員W2"], ["2026-12-25T08:25", "統括役"], ["2026-12-28T15:30", "統括役・見"], ["2026-12-25T14:30", "W1"]]);
    const jan = Date.parse("2026-12-31T17:00:00Z"); // JST 01/01 02:00＝年をまたぐ（12/30 は前の年・01/01 は今の年）
    assert.deepEqual(stampedLines("[12/30 01:13 W2] a\n[01/01 01:55 統括役] b", jan).map((l) => md(l.atMs).slice(0, 10)), ["2026-12-30", "2027-01-01"]);
    assert.equal(stampedLines("[12/28 15時台 統括役] 晩の数待ち（testing）に\\n[12/28 14:46 作業員W2] (a) の枝", N0).length, 2, "「\\n」の2字でくっついた2つの行（#2002 の8行目）");
    assert.equal(stampedLines("[13/01 10:00 W1] 月が無い\n[12/31 25:00 W1] 時が無い", N0).length, 0);
  });

  t("1行の読み: 作業員の待つ言葉・答えの言葉・後で終わる方・統括役は自分の先送りだけ待ち", () => {
    const k = (actor: string, text: string) => conductorLineKind({ actor, text });
    for (const s of ["上限 0.30 ドル・統括役の OK 待ち）", "待つ物: 束が main に入ること・② の OK（統括役）", "地図の穴 17行の束ね方を統括役に聞く", "書面を統括役へ送った・OK 待ち", "直し方は明日の昼に統括役が決める", "(3) 12/31 の off/on は --repeat=3。統括役の答え待ち", "残り（統括役の判断待ち）: 一手ごとの次の駅", "統括役の OK 待ちです"])
      assert.equal(k("作業員W2（LLM 0）", s), "wait", s);
    assert.equal(k("作業員W2", "作ったら sha と試験の数を統括役へ（束は統括役が決める）"), null, "流れの説明は待ちでない（#2090）");
    assert.equal(k("作業員W2", "段を testing に"), null);
    for (const s of ["12/30 は統括役の OK 待ちだった", "統括役の OK 待ちで止まっていたのを再開"]) assert.equal(k("作業員W2", s), "answer", s);
    for (const s of ["段上げは2本（統括役 12/30 の決め (B)）", "widen の数え（統括役 12/30 の (2)・網）", "統括役 19:31 の頼みを受けた", "統括役の答え（12/31）: ア", "統括役の OK を受けて作る", "OK をもらった"])
      assert.equal(k("作業員W1", s), "answer", s);
    assert.equal(k("作業員W2", "統括役の答え（12/31）: ア。次の ② は統括役の OK 待ち"), "wait", "後で終わる方＝待ち");
    assert.equal(k("作業員W2", "統括役の OK 待ち → 統括役 01/01 の答え: OK"), "answer", "後で終わる方＝答え");
    assert.equal(k("統括役", "直すかどうかは統括役の判断待ち（本番の作り手の動きが変わる）"), "wait", "統括役の自分の先送り（#1995）");
    assert.equal(k("統括役", "今夜の見張りの穴: #2002 が統括役の OK 待ちで2日止まった（点検は見ていない）"), "answer", "#2190 の 02:06");
    assert.equal(k("統括役", "第2の竹内が取っておいた番に答える時の RAG はその番より前の記録だけ・残りは統括役に聞いてから"), "answer", "#1639 の 01:44");
    assert.equal(k("統括役", "葉の側の4つは昼に統括役が決める"), "answer", "先送りの形（〜かは・〜方は）でない");
    assert.equal(k("統括役", "12/26 22:11 の「直し方は明日の昼に統括役が決める」への答え（5日答えていなかった）: 直し方は1か所の裁き"), "answer", "作業員の言葉を「」で引いた答え（01/01 02:40 の #1839）");
    assert.equal(k("統括役", "12/26 の「直し方は統括役が決める」を受けて、直すかどうかは統括役の判断待ち（数を見てから）"), "wait", "「」の外の先送りは待ちのまま");
    assert.equal(k("作業員W2", "統括役の OK 待ちへの答えをもらった"), "answer");
    assert.equal(k("統括役", "W1 の「直し方は統括役が決める」は #1833 の束に入れた"), "answer", "「」の中だけの先送りは統括役の待ちにしない（答えの言葉が無くても）");
    assert.equal(k("統括役・見回り（1人1つ）", "段をはっきり付けてください"), "answer");
    assert.equal(k("竹内さんの OK（問い f447b972）", "拾い直す"), "answer");
  });

  t("#2002 の実物: 12/30 01:13 の待ちが一番新しいまま＝12/31 12:00 に35時間で止まり・01/01 01:55 の統括役の答えで消える", () => {
    const xs = conductorWaits([rowOf(2002, W2002)], N0);
    assert.equal(xs.length, 1);
    assert.deepEqual([xs[0].id, xs[0].waitBy, xs[0].hours, md(Date.parse(xs[0].waitAt))], [2002, "作業員W2", 35, "2026-12-30T01:13"]);
    assert.ok(xs[0].text.endsWith("② の OK（統括役）"), xs[0].text);
    const N1 = Date.parse("2026-12-31T17:10:00Z"); // JST 01/01 02:10
    assert.equal(conductorWaits([rowOf(2002, W2002)], N1)[0].hours, 49, "答えが無ければ49時間");
    const [line, ...rest] = W2002.split("\n");
    assert.equal(conductorWaits([rowOf(2002, [line, ANSWER_0155, ...rest].join("\n"))], N1).length, 0, "統括役の答えの後は止まりでない");
  });

  t("待ちの後に統括役の言葉を引いた行・1時間より後に進めた行があれば止まりにしない・同じ書き込みの続きと行の並びでは消さない", () => {
    const wait = "[12/30 07:10 作業員W2（LLM 0）] 書面はスクラッチの shomen.txt・統括役の OK 待ち";
    assert.equal(conductorWaits([rowOf(2081, wait + "\n[12/30 07:29 作業員W2] ③ を作った（統括役 12/30 07:20 の OK）")], N0).length, 0, "#2081: 答えを引いて進めた");
    assert.equal(conductorWaits([rowOf(1, wait + "\n[12/30 15:49 作業員W2] 作りは済み・試験中へ")], N0).length, 0, "1時間より後に進めた行");
    assert.equal(conductorWaits([rowOf(1, wait + "\n[12/30 07:11 作業員W2] 書面の続き（②前提）")], N0).length, 1, "同じ書き込みの続き");
    assert.equal(conductorWaits([rowOf(1, "[12/30 07:11 作業員W2] 書面の続き\n" + wait)], N0).length, 1, "行の並びでなく時刻で比べる");
    assert.equal(conductorWaits([rowOf(1, "[12/30 05:00 統括役] OK\n" + wait)], N0).length, 1, "待ちより前の答えは答えにならない");
  });

  t("12時間の線・段（竹内さん待ちと閉じた行は見ない）・時刻の無い行の待ちは読まない・古い順", () => {
    const at = (d: string, hm: string) => "[" + d + " " + hm + " 作業員W1] 統括役の答え待ち";
    assert.equal(conductorWaits([rowOf(1, at("12/31", "00:30"))], N0).length, 0, "11.5時間");
    assert.equal(conductorWaits([rowOf(1, at("12/30", "23:30"))], N0).length, 1, "12.5時間");
    assert.equal(CONDUCTOR_WAIT_HOURS, 12);
    for (const stage of ["waiting_owner", "done", "dropped", "on"]) assert.equal(conductorWaits([rowOf(1, at("12/28", "01:10"), stage)], N0).length, 0, stage);
    for (const stage of ["todo", "building", "testing", "blocked", "built_off"]) assert.equal(conductorWaits([rowOf(1, at("12/28", "01:10"), stage)], N0).length, 1, stage);
    const xs = conductorWaits([
      rowOf(1652, at("12/28", "01:10"), "todo"),
      rowOf(1839, "[12/26 22:11 W1] 続き: 直し方は明日の昼に統括役が決める", "todo", "作業員W1"),
      rowOf(9, "[12/30 09:00 作業員W1] 時刻だけ\n時刻の無い行: 統括役に聞く"),
    ], N0);
    assert.deepEqual(xs.map((x) => [x.id, x.waitBy]), [[1839, "W1"], [1652, "作業員W1"]]);
    assert.equal(conductorWaits([], N0).length, 0);
    assert.equal(conductorWaits([rowOf(1, "")], N0).length, 0);
  });
}
// 2027-01-02 統括役（流れの点検 01/02 00:38 の赤 576・本番: 作業名に番号1つ 368＝閉じた行 50・開いた行 318・work_log_task で結べたのは 1）
t("作業名の #番号: 2〜5桁だけ・重ねない・#L-W や No.41 は数えない", () => {
  assert.deepEqual(taskLedgerIds("#1487 の続き 段の表が2回とも落ちた後の空の控え"), [1487]);
  assert.deepEqual(taskLedgerIds("#2253 の1歩目（#2235 の見立て・#2253 の続き）"), [2253, 2235]);
  assert.deepEqual(taskLedgerIds("#L-W の倉庫・No.41 の9番・#1 だけ・#123456 は桁が多い"), []);
  assert.deepEqual(taskLedgerIds(null), []);
});
t("作業名の #番号で台帳に結ぶ: 全部閉じた＝closed・どれか開いた＝held・番号が無い／台帳に無い＝loose", () => {
  const st = new Map<number, string>([[1487, "done"], [1491, "on"], [2253, "todo"], [1966, "testing"], [2009, "dropped"]]);
  assert.equal(threadHoldOf("#1487 の続き", st), "closed");
  assert.equal(threadHoldOf("#1491 と #2009（見積は返信の約束が先）", st), "closed");
  assert.equal(threadHoldOf("#2253 の1歩目", st), "held");
  assert.equal(threadHoldOf("#1487 の後で #1966 を進める", st), "held", "1つでも開いていれば台帳が持つ");
  assert.equal(threadHoldOf("夜の試験の前倒し（10/24 run-queue）", st), "loose");
  assert.equal(threadHoldOf("#9999 は台帳に無い", st), "loose");
  assert.equal(threadHoldOf("#1487 と #9999（片方が台帳に無い）", st), "loose", "全部読めない時は閉じたと決めない");
});
t("棚卸し: work_log_task の無い作業は、3日を超えた物だけ作業名の #番号で結んで閉じる（今動く作業は番号で閉じない）", () => {
  const threads = [{ task: "#1487 の続き（W2）", status: "progress" }, { task: "#1491 見積（W1）", status: "progress" }, { task: "#2253 の1歩目", status: "progress" }, { task: "#1487 を見て今やる（統括役）", status: "progress" }, { task: "#1487 と #9999", status: "progress" }];
  const ledger = [
    { id: 1487, stage: "done", work_log_task: null, title: "a" },
    { id: 1491, stage: "dropped", work_log_task: null, title: "b", blocker: "置き換わり: #1500 が持つ", next_step: "" },
    { id: 2253, stage: "todo", work_log_task: null, title: "c" },
  ];
  const old = new Set(["#1487 の続き（W2）", "#1491 見積（W1）", "#2253 の1歩目", "#1487 と #9999"]);
  const plan = sweepPlan(threads, ledger, old);
  assert.deepEqual(plan.map((p) => [p.task, p.status, p.link]), [["#1487 の続き（W2）", "done", "task_id"], ["#1491 見積（W1）", "stopped", "task_id"]]);
  assert.deepEqual(sweepPlan(threads, ledger).length, 0, "名簿を渡さなければ番号では結ばない（前の形）");
  // work_log_task の結びが先（番号より前・前の試験と同じ）
  const l2 = [{ id: 7, stage: "todo", work_log_task: "#1487 の続き（W2）", title: "x" }, ...ledger];
  assert.deepEqual(sweepPlan(threads, l2, old).map((p) => p.task), ["#1491 見積（W1）"], "work_log_task で開いた行に結ばれた作業は番号で閉じない");
});
console.log(`stall-detectors: ${ok} ok`);
