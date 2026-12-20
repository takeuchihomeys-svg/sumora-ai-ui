// 2026-12-01 作業員D: ストレージの見張り（安全の線・手順・朝の1行・毎週か空きが線を切った時）
// 実行: npx tsx scripts/lib/__tests__/storage-watch.test.ts
import assert from "node:assert/strict";
import { safeOf, removeSteps, storageMorningLine, fullRunDue, NOISE_RE, VIDEO_TEMP_RE, queueCwdNames, healthBroken } from "../storage-watch";

const now = Date.parse("2026-12-01T12:00:00Z");
const W = (o: Partial<Parameters<typeof safeOf>[0]>) => ({ name: "old-1110", branch: "feat/x", headInBranch: true, dirty: [], lastTouchMs: now - 10 * 86_400_000, sizeBytes: 80 * 1024 ** 2, ...o });
assert.equal(safeOf(W({}), { nowMs: now, openLedgerText: "" }).safe, true);
assert.ok(safeOf(W({ name: "exam-night" }), { nowMs: now, openLedgerText: "" }).why.includes("今使っている作業場所"));
assert.ok(safeOf(W({ lastTouchMs: now - 86_400_000 }), { nowMs: now, openLedgerText: "" }).why.includes("3日以内に触った"));
assert.equal(safeOf(W({ dirty: ["scripts/brain-exam/gate-excluded.json", "memory/rules_digest_review.md", "scripts/tmp-a.ts"] }), { nowMs: now, openLedgerText: "" }).safe, true); // 雑音だけ
assert.equal(safeOf(W({ dirty: ["app/lib/x.ts"] }), { nowMs: now, openLedgerText: "" }).safe, false);
assert.equal(safeOf(W({ branch: null, headInBranch: false }), { nowMs: now, openLedgerText: "" }).safe, false);
assert.equal(safeOf(W({}), { nowMs: now, openLedgerText: "作業場所 old-1110 に途中が残っている" }).safe, false);
assert.equal(safeOf(W({ branch: "feat/admin-link" }), { nowMs: now, openLedgerText: "枝 feat/admin-link（3c9e15c7f）" }).safe, false);
const st = removeSteps("C:/r", ["a"]);
assert.ok(st[1].startsWith(String.raw`cmd /c rmdir "C:\r\.claude\worktrees\a\node_modules"`) && st[2].includes("worktree remove") && st[0].includes("ReparsePoint"));
assert.ok(storageMorningLine({ freeBytes: 10 * 1024 ** 3, worktrees: 0, worktreeBytes: null, tempOldBytes: null, videoTempBytes: null, safe: [], full: false }).includes("⚠"));
assert.ok(!storageMorningLine({ freeBytes: 40 * 1024 ** 3, worktrees: 0, worktreeBytes: null, tempOldBytes: null, videoTempBytes: null, safe: [], full: false }).includes("⚠"));
assert.equal(fullRunDue(Date.parse("2026-12-06T14:00:00Z"), 40 * 1024 ** 3), true); // 日曜の晩（JST 23時）
assert.equal(fullRunDue(Date.parse("2026-12-02T14:00:00Z"), 40 * 1024 ** 3), false);
assert.equal(fullRunDue(Date.parse("2026-12-02T14:00:00Z"), 10 * 1024 ** 3), true);
assert.ok(NOISE_RE.test("scripts/brain-exam/gate-excluded.json") && !NOISE_RE.test("app/lib/a.ts"));
assert.ok(VIDEO_TEMP_RE.test("tmpab12cd_x") && !VIDEO_TEMP_RE.test("claude"));

// 12/20 統括役: 試験の係の列の依頼が使う作業場所は消さない・本体の node_modules が崩れたら止める
assert.deepEqual(queueCwdNames([{ cwd: "C:/Users/x/sumora-ai-ui/.claude/worktrees/w1-exam-1216" }, { cwd: "c:\\Users\\x\\sumora-ai-ui\\.claude\\worktrees\\w4-first-contact" }, { cwd: null }, {}]).sort(), ["w1-exam-1216", "w4-first-contact"]);
const wq = { name: "w1-exam-1216", branch: "w1-x", headInBranch: true, dirty: [], lastTouchMs: 0, sizeBytes: null };
assert.equal(safeOf(wq, { nowMs: Date.parse("2026-12-20T00:00:00Z"), openLedgerText: "", queueNames: ["w1-exam-1216"] }).safe, false);
assert.equal(safeOf(wq, { nowMs: Date.parse("2026-12-20T00:00:00Z"), openLedgerText: "", queueNames: [] }).safe, true);
assert.equal(healthBroken({ topLevel: 900, missing: [] }, { topLevel: 900, missing: [] }), null);
assert.ok(healthBroken({ topLevel: 900, missing: [] }, { topLevel: 0, missing: [] }));
assert.ok(healthBroken({ topLevel: 900, missing: [] }, { topLevel: 900, missing: ["pdfjs-dist"] }));
assert.equal(healthBroken({ topLevel: 900, missing: ["rimraf"] }, { topLevel: 901, missing: ["rimraf"] }), null);
console.log("storage-watch: ok");
