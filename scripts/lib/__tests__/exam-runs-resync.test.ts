// 2026-12-23 W2（統括役の頼み）: 係の結果のファイルを exam_runs に入れ直す時の選び方（scripts/lib/exam-runs-resync.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-runs-resync.test.ts
import assert from "node:assert/strict";
import { isQueueResultFile, jstDayStartIso, resultInWindow, resyncPlan, resyncSkipReason } from "../exam-runs-resync";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
t("結果のファイル", isQueueResultFile("w2-kbsit-tsc2.json") && isQueueResultFile("night-base-2026-12-20.json"));
t("結果でないファイル（回数・下敷き・漏れの注・ログ・知らせ）", !isQueueResultFile("w1-nup-on.reps.json") && !isQueueResultFile("w1-nup-on-cf.reps.json") && !isQueueResultFile("x.underlay.json") && !isQueueResultFile("x.leak-note.json") && !isQueueResultFile("x.out.log") && !isQueueResultFile("notify.jsonl") && !isQueueResultFile("results.md"));
t("JST の0時", jstDayStartIso("2026-12-13") === "2026-12-12T15:00:00.000Z" && jstDayStartIso("12/13") === null);
const since = jstDayStartIso("2026-12-13")!, until = jstDayStartIso("2026-12-24")!;
t("at が窓の中", resultInWindow("2026-12-23T00:54:32.758Z", NaN, since, until));
t("at が窓の前（JST 12/12 23:59）は入れない", !resultInWindow("2026-12-12T14:59:59.000Z", NaN, since, until));
t("at が無ければファイルの時刻", resultInWindow(null, Date.parse("2026-12-15T03:41:50Z"), since, null) && !resultInWindow(null, Date.parse("2026-12-01T00:00:00Z"), since, null));
t("読めない at はファイルの時刻", resultInWindow("きのう", Date.parse("2026-12-20T00:00:00Z"), since, until));
const plan = resyncPlan([
  { label: "w2-kbsit-tsc1", atMs: Date.parse("2026-12-23T00:18:39Z") },
  { label: "w2-kbsit-tsc2", atMs: Date.parse("2026-12-23T00:54:32Z") },
  { label: "w1-typeA-on", atMs: Date.parse("2026-12-20T17:42:22Z") },
], new Set(["w2-kbsit-tsc1"]));
t("exam_runs にある label は入れない（今ある行は上書きしない）", plan.insert.join(",") === "w2-kbsit-tsc2,w1-typeA-on" && plan.already.join(",") === "w2-kbsit-tsc1");
t("日ごと（JST）の数", plan.byDay["2026-12-23"]?.files === 2 && plan.byDay["2026-12-23"]?.insert === 1 && plan.byDay["2026-12-21"]?.insert === 1);
t("固まりの印（stale）は入れ直さない・ふつうの結果は入れる", !!resyncSkipReason({ label: "x", stale: true, verdict: "固まり" }) && resyncSkipReason({ label: "x", verdict: "tsc 0（GitHub）", at: "2026-12-23T00:54:32Z" }) === null && !!resyncSkipReason(null));
console.log(`exam-runs-resync ok ${n}`);
