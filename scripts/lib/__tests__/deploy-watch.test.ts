// 実行: npx tsx scripts/lib/__tests__/deploy-watch.test.ts
import assert from "node:assert/strict";
import { deployWatchLine } from "../deploy-watch";

const now = Date.parse("2026-12-01T12:00:00Z");
const prod = { state: "READY", sha: "c982eb7b9aaaa", createdAt: Date.parse("2026-11-28T13:03:00Z") };
// 12/02 の実例: 本番が main より遅れ、未出しの一番古いコミットが 50時間前 → ⚠
const a = deployWatchLine({ prod, mainSha: "cd1a78708bbbb", behind: 40, oldestUndeployedAt: now - 50 * 3_600_000, nowMs: now });
assert.ok(a.warn && a.line.includes("⚠") && a.line.includes("40コミット") && a.line.includes("50時間前") && a.line.includes("c982eb7"));
// 遅れが 24時間以内なら ⚠ にしない
assert.equal(deployWatchLine({ prod, mainSha: "x", behind: 3, oldestUndeployedAt: now - 5 * 3_600_000, nowMs: now }).warn, false);
// main の先頭
const b = deployWatchLine({ prod, mainSha: prod.sha, behind: 0, oldestUndeployedAt: null, nowMs: now });
assert.ok(!b.warn && b.line.includes("main の先頭"));
// 一番新しい出しが ERROR・読めない
assert.ok(deployWatchLine({ prod: { ...prod, state: "ERROR" }, mainSha: "x", behind: 0, oldestUndeployedAt: null, nowMs: now }).warn);
assert.ok(deployWatchLine({ prod: null, mainSha: null, behind: null, oldestUndeployedAt: null, nowMs: now }).warn);
console.log("deploy-watch ok");
