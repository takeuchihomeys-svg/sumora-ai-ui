// npx tsx scripts/lib/__tests__/decision-turns.test.ts
import assert from "node:assert/strict";
import { decisionTurnsOf } from "../decision-turns";

const M = (sender: string, text: string, at: string, w: string | null = null) => ({ sender, text, created_at: `2026-10-01T${at}:00Z`, staff_writer: w });
const msgs = [
  M("staff", "何卒よろしくお願い致します", "01:00", "takeuchi"),
  M("customer", "よろしくお願いします", "01:05"),
  M("staff", "物件お送り致します", "01:50", "takeuchi"),
  M("customer", "間取りは2LDKもありますか？", "02:00"),
  M("staff", "お探し致します", "02:10", "takeuchi"),
];
const r = decisionTurnsOf("c1", msgs, [], { sinceMs: Date.parse("2026-09-01T00:00:00Z") });
assert.ok(r.some((x) => x.decision === "n15") && r.some((x) => x.decision === "n17"), JSON.stringify(r));
// 申込の後は入れない
assert.equal(decisionTurnsOf("c1", msgs, [], { sinceMs: 0, appliedMs: Date.parse("2026-10-01T00:30:00Z") }).length, 0);
// 竹内さん以外の返信の番は入れない
const emp = [M("staff", "何卒よろしくお願い致します", "01:00", "employee"), M("customer", "よろしくお願いします", "01:05"), M("staff", "はい", "01:10", "employee")];
assert.equal(decisionTurnsOf("c2", emp, [], { sinceMs: 0 }).length, 0);
console.log("decision-turns ok 3");
