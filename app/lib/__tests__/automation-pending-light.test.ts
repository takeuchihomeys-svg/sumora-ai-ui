// 2026-12-20 W2: /api/automation/pending を軽く（automation-pending-light.ts）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PENDING_PICK_COLS, shouldSweepNow, claimedCommandOut } from "../automation-pending-light";

let n = 0;
assert.equal(shouldSweepNow(null, 1000), true); n++;
assert.equal(shouldSweepNow(1000, 30_000), false, "1分たたない"); n++;
assert.equal(shouldSweepNow(1000, 61_000), true, "1分たった"); n++;
assert.equal(shouldSweepNow(70_000, 1000), true, "時計が戻った"); n++;

// 拡張に返す1件: 拾った行の全部の列＋選んだ行＋status running
const picked = { id: "a", created_at: "t", status: "pending", command_type: "search", sites: ["realpro"], payload: { source: "aix" }, picked_up_at: null };
const claimed = { ...picked, status: "running", picked_up_at: "now", customer_ids: ["c1"], results: { big: true }, total_customers: 1 };
const out = claimedCommandOut(picked, claimed);
assert.equal(out.status, "running"); n++;
assert.deepEqual(out.customer_ids, ["c1"], "拡張が読む customer_ids は届く"); n++;
assert.deepEqual(out.payload, { source: "aix" }); n++;
assert.equal(out.picked_up_at, null, "選んだ時の値（今までと同じ）"); n++;
assert.equal(claimedCommandOut(picked, null).status, "running"); n++;

// 選ぶ関数が読む列が全部入っている（automation-sources.ts の row.xxx / c.xxx を数える）
const src = readFileSync(join(__dirname, "..", "automation-sources.ts"), "utf8");
const used = new Set([...src.matchAll(/\b(?:row|c|cmd)\.(created_at|payload|sites|command_type|picked_up_at|completed_at|customer_ids|results|status)\b/g)].map((m) => m[1]));
const cols = new Set(PENDING_PICK_COLS.split(",").map((s) => s.trim()));
for (const u of used) { assert.ok(cols.has(u), `選ぶ関数が読む ${u} が列に無い`); n++; }
console.log(`automation-pending-light: ${n} 通り OK（選ぶ関数の列 ${[...used].join(",")}）`);
