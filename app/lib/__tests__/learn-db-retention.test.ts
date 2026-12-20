// 2026-12-20 竹内さん「これしたらなにがおきるのか　ちゃんと条件はよみとれるのか　大丈夫なら６０日等にする」
//   構造を見る: 60日の線・残す行（通常・スタッフ・旧形式・読んだ写真）・日ごとに代表1行・試験の正解の行・営業時間は消さない・既定は dry
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  LEARN_DB_RETENTION_DAYS, KEEP_SUPERVISOR_LOG_IDS, retentionCutoffIso, isRetentionApplyHour, retentionModeFromEnv,
  isMotionRowDeletable, pickSupervisorLogDeletions, jstDay, chunk,
} from "../learn-db-retention";
import { KEEP_OUTSIDE_CAP_OR } from "../learn-rows-keep";
import { LEARN_PERIODS } from "../learn-periods";
const HISTORY_DAYS_FOR_TEST = LEARN_PERIODS.historyMs / 86400_000;

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean, detail?: unknown) => {
  if (cond) { pass++; console.log("✓", name); } else { fail++; console.log("✗", name, detail === undefined ? "" : JSON.stringify(detail)); }
};

const NOW = Date.UTC(2026, 11, 20, 19, 20); // JST 12/21 4:20
const cut = retentionCutoffIso(NOW);

ok("既定は60日", LEARN_DB_RETENTION_DAYS === 60 && cut === new Date(NOW - 60 * 86400_000).toISOString(), cut);
ok("60日は束の読み（30日）より長い", LEARN_DB_RETENTION_DAYS > HISTORY_DAYS_FOR_TEST);

// 既定は数えるだけ
ok("env が空なら dry", retentionModeFromEnv(undefined) === "dry" && retentionModeFromEnv("") === "dry");
ok("on や 1 では消さない（apply の字だけ）", retentionModeFromEnv("on") === "dry" && retentionModeFromEnv("1") === "dry");
ok("apply で消す", retentionModeFromEnv(" Apply ") === "apply");

// 営業時間は消さない
ok("JST 4:20 は消してよい", isRetentionApplyHour(NOW));
ok("JST 22:00 は消してよい", isRetentionApplyHour(Date.UTC(2026, 11, 20, 13, 0)));
ok("JST 8:00 は消さない", !isRetentionApplyHour(Date.UTC(2026, 11, 20, 23, 0)));
ok("JST 14:00 は消さない", !isRetentionApplyHour(Date.UTC(2026, 11, 20, 5, 0)));

// 動きの記録: 残す行の線が束の別枠（KEEP_OUTSIDE_CAP_OR）と食い違わない
const old = new Date(NOW - 61 * 86400_000).toISOString();
const recent = new Date(NOW - 59 * 86400_000).toISOString();
ok("61日前・aix・未読は消す", isMotionRowDeletable({ created_at: old, mode: "aix", shot_learn: null }, cut));
ok("61日前・ai・未読は消す", isMotionRowDeletable({ created_at: old, mode: "ai", shot_learn: null }, cut));
ok("59日前は消さない", !isMotionRowDeletable({ created_at: recent, mode: "aix", shot_learn: null }, cut));
ok("読んだ写真は消さない", !isMotionRowDeletable({ created_at: old, mode: "aix", shot_learn: { x: 1 } }, cut));
ok("通常は消さない", !isMotionRowDeletable({ created_at: old, mode: "normal", shot_learn: null }, cut));
ok("スタッフは消さない", !isMotionRowDeletable({ created_at: old, mode: "staff", shot_learn: null }, cut));
ok("旧形式（mode 空）は消さない", !isMotionRowDeletable({ created_at: old, mode: null, shot_learn: null }, cut));
ok("束の別枠の条件は読んだ写真か通常（消す線と同じ前提）", KEEP_OUTSIDE_CAP_OR === "shot_learn.not.is.null,mode.eq.normal");

// 統括のログ: 日ごとに代表1行
const d = (dayOffset: number, hourJst: number, min = 0) => new Date(Date.UTC(2026, 9, 1 + dayOffset, hourJst - 9, min)).toISOString();
const rows = [
  { id: 1, scope: "realpro", created_at: d(0, 10), verdict: "ok" },
  { id: 2, scope: "realpro", created_at: d(0, 12), verdict: "ok" },          // 代表（llm_think 以外の最新）
  { id: 3, scope: "realpro", created_at: d(0, 23), verdict: "llm_think" },   // 最新だが llm_think
  { id: 4, scope: "itandi", created_at: d(0, 11), verdict: "llm_think" },
  { id: 5, scope: "itandi", created_at: d(0, 13), verdict: "llm_think" },    // llm_think しか無い日 → 最新
  { id: 6, scope: "realpro", created_at: d(1, 1), verdict: "ok" },           // JST の次の日（UTC では前の日）
  { id: 3839, scope: "realpro", created_at: d(0, 9), verdict: "ok" },        // 試験の正解の行
  { id: 9, scope: "realpro", created_at: recent, verdict: "ok" },            // 60日より新しい
];
const plan = pickSupervisorLogDeletions(rows, cut);
ok("代表と試験の行と新しい行は残し、残りを消す", JSON.stringify(plan.deleteIds) === JSON.stringify([1, 3, 4]), plan);
ok("代表は (scope, JST の日) ごと＝3", plan.keptRepresentatives === 3, plan);
ok("試験の行は残る", plan.keptPinned === 1 && !plan.deleteIds.includes(3839), plan);
ok("JST の日で分ける（UTC の前日 16時＝JST 次の日 1時）", jstDay(d(1, 1)) === "2026-10-02");

// 試験の正解の行の一覧が truth.json と同じ
const truth = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "scripts", "search-pro-exam", "truth.json"), "utf8")) as Array<{ log_id: number }>;
const want = [...new Set(truth.map((t) => t.log_id))].sort((a, b) => a - b);
ok("KEEP_SUPERVISOR_LOG_IDS は truth.json の log_id と同じ", JSON.stringify([...KEEP_SUPERVISOR_LOG_IDS].sort((a, b) => a - b)) === JSON.stringify(want), { want });

ok("chunk", JSON.stringify(chunk([1, 2, 3, 4, 5], 2)) === "[[1,2],[3,4],[5]]");

console.log(`\n${pass} PASS / ${fail} FAIL`);
if (fail) process.exit(1);
