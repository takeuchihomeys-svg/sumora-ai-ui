// scripts/lib/__tests__/pending-writes.test.ts — 待たずに流した書き込みを、同期の長い仕事の前に待つ（台帳 #1888・exam_results_in_db の偽の赤）
// 実行: npx tsx scripts/lib/__tests__/pending-writes.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPendingWrites, settleLogLine, PENDING_WRITES_MAX_MS } from "../pending-writes";

let ok = 0;
const tests: Array<[string, () => Promise<void> | void]> = [];
const t = (name: string, fn: () => Promise<void> | void) => tests.push([name, fn]);
const later = <T,>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const laterFail = (ms: number) => new Promise<never>((_, rj) => setTimeout(() => rj(new Error("db down")), ms));

t("覚えた約束が全部終わるまで待つ・終わった物は数えから外れる", async () => {
  const pw = createPendingWrites();
  const a = pw.track(later(20, "a"));
  pw.track(later(40, "b"));
  assert.equal(pw.size(), 2);
  assert.equal(await a, "a"); // そのまま返す
  await later(0, null); // 終わった a の「外す」が回るまで1回り待つ
  assert.equal(pw.size(), 1);
  const s = await pw.settle(5_000);
  assert.deepEqual({ settled: s.settled, left: s.left }, { settled: 1, left: 0 });
  assert.equal(pw.size(), 0);
});

t("落ちた約束も待ちから外れる（誤りは呼ぶ側の catch・ここで投げない）", async () => {
  const pw = createPendingWrites();
  pw.track(laterFail(10).catch(() => "caught"));
  pw.track(laterFail(15)).catch(() => undefined);
  const s = await pw.settle(5_000);
  assert.equal(s.left, 0);
  assert.equal(s.settled, 2);
});

t("待ちきれない物はそのまま残す（上限で戻る・係を止めない）", async () => {
  const pw = createPendingWrites();
  pw.track(later(400, "slow"));
  const t0 = Date.now();
  const s = await pw.settle(30);
  assert.ok(Date.now() - t0 < 300, "上限より長く待った");
  assert.equal(s.left, 1);
  assert.equal(s.settled, 0);
  assert.ok(settleLogLine(s)!.includes("待ちきれない 1本"));
  await pw.settle(2_000);
  assert.equal(pw.size(), 0);
});

t("覚えている物が無ければすぐ戻る・記録の行はふだん黙る", async () => {
  const pw = createPendingWrites();
  assert.deepEqual(await pw.settle(), { settled: 0, left: 0, waitedMs: 0 });
  assert.equal(settleLogLine({ settled: 0, left: 0, waitedMs: 0 }), null);
  assert.equal(settleLogLine({ settled: 2, left: 0, waitedMs: 1_200 }), null); // すぐ済んだ
  assert.ok(settleLogLine({ settled: 1, left: 0, waitedMs: 12_000 })!.includes("済み 1本・12秒"));
  assert.equal(PENDING_WRITES_MAX_MS, 60_000);
});

// 係の台本につながっているか（12/27 の実物: 依頼の終わりの書き込みが void のまま朝の1枚の同期の22分を待った）
t("係の台本: 依頼の終わりの書き込み2つを覚え、見回りの頭（同期の長い仕事より前）で待つ", () => {
  const src = readFileSync(join(__dirname, "..", "..", "exam-conductor.ts"), "utf8");
  assert.ok(src.includes('import { createPendingWrites, settleLogLine } from "./lib/pending-writes"'), "import が無い");
  assert.equal((src.match(/PENDING_DB\.track\(\(async \(\) => \{/g) ?? []).length, 2, "exam_runs と脚ごとの欠けの2つを覚える");
  assert.ok(!/void \(async \(\) => \{\r?\n\s*const \{ toExamRunFromConductor/.test(src), "exam_runs の書き込みが void のまま");
  const loop = src.indexOf("for (;;) {");
  const settle = src.indexOf("await PENDING_DB.settle()", loop);
  const firstSync = src.indexOf("spawnSyncBeat(", loop);
  assert.ok(loop > 0 && settle > loop && settle < firstSync, "見回りの頭で、最初の同期の長い仕事より前に待つ");
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); ok++; } catch (e) { console.error(`✗ ${name}`); throw e; }
  }
  console.log(`pending-writes ok ${ok}`);
})().catch((e) => { console.error(e); process.exit(1); });
