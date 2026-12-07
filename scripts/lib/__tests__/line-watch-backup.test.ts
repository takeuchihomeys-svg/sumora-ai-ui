// 実行: npx tsx scripts/lib/__tests__/line-watch-backup.test.ts
import assert from "node:assert/strict";
import { backupDiff, BACKUP_COLS } from "../../line-watch-backup";

const row = (id: number, w: string | null, verdict = "same") => ({ id, staff_first_at: null, staff_texts: [], staff_aix: [], decision_id: null, verdict, verdict_detail: { staff_writer: w }, scene_key: "x", draft_ready_before_staff: null, judge_version: "v", evaluated_at: "t" }) as never;
const bk = [row(1, "takeuchi"), row(2, "employee"), row(3, null), row(4, "takeuchi")];
const now = new Map<number, never>([[1, row(1, "employee")], [2, row(2, "employee")], [3, row(3, "employee", "different")]]);
assert.deepEqual(backupDiff(bk, now), { same: 1, changed: 2, writerChanged: 2, verdictChanged: 1, missing: 1 });
assert.ok(BACKUP_COLS.includes("verdict_detail") && BACKUP_COLS.includes("staff_aix") && BACKUP_COLS.includes("judge_version"), "付け直しが書く列を全部控える");
console.log("line-watch-backup ok");
