// app/lib/__tests__/line-watch-eval-stage.test.ts — 見張りの判定を段階のスイッチの入れ物の中で回す（2026-12-25 作業員W2・偽の DB・LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/line-watch-eval-stage.test.ts
//   12/25 の本番: WATCH_FIRST_MOVE は表で all（12/17〜）なのに、手元の付け直し（line-watch-rejudge --same-as-cron --apply）の 585行（12/23 23時）・7行（12/25 6時）で
//   verdict_detail.first_move が0（cron の 12/24 20:40 は 27/27）。判定の輪が同期で回るので、入れ物の外の表の先読みが間に合わず env だけで読んでいた。
//   evaluateLineWatchTurns は入れ物が無い時だけ表を読み直して会話 id なしの入れ物で回す（表の all／off だけ効く＝入れ物の外の読みと同じ範囲）を止める
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runWithSwitchStage, currentSwitchStage, type SwitchStageCtx } from "../switch-stage";
import { watchFirstMoveOn } from "../watch-first-move";
import { evaluateLineWatchTurns } from "../line-watch-eval-server";

let pass = 0, fail = 0;
async function t(name: string, fn: () => void | Promise<void>) { try { await fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`); } }

/** どの呼び方にも自分を返し、await で空の答えになる偽の DB（呼ばれた時の入れ物を控える） */
function fakeSb() {
  const seen: Array<SwitchStageCtx | null> = [];
  const builder: Record<string, unknown> = new Proxy({}, {
    get(_t, k) {
      if (k === "then") return (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok);
      return () => builder;
    },
  }) as Record<string, unknown>;
  const sb = { from() { seen.push(currentSwitchStage()); return builder; }, rpc() { return builder; } };
  return { sb, seen };
}

(async () => {
  const table: SwitchStageCtx = { conversationId: null, overrides: [{ switch_name: "WATCH_FIRST_MOVE", stage: "all" }], loadedAt: Date.now(), fellBack: false };
  await t("表で all の WATCH_FIRST_MOVE は入れ物の中だけ on（入れ物の外・env なしは off＝first_move が落ちる訳）", () => {
    assert.equal(runWithSwitchStage(table, () => watchFirstMoveOn({})), true);
    assert.equal(watchFirstMoveOn({}), false);
  });
  await t("入れ物の無い時は入れ物を作って中で回す（DB を読む時に入れ物がある）", async () => {
    const { sb, seen } = fakeSb();
    await evaluateLineWatchTurns(sb as never, { dry: true, nowMs: Date.parse("2026-12-25T11:40:00Z") });
    assert.ok(seen.length > 0, "DB を読んでいない");
    assert.ok(seen.every((c) => c !== null && c.conversationId === null), "入れ物の外で読んだ");
    assert.equal(currentSwitchStage(), null, "呼んだ側に入れ物を残さない");
  });
  await t("もう入れ物がある時はそれをそのまま使う（作り直さない）", async () => {
    const { sb, seen } = fakeSb();
    await runWithSwitchStage(table, () => evaluateLineWatchTurns(sb as never, { dry: true, nowMs: Date.parse("2026-12-25T11:40:00Z") }));
    assert.ok(seen.length > 0 && seen.every((c) => c === table));
  });
  await t("置き場: 表は毎回読み直す（fresh）・読めない時は入れ物なしで今まで通り", () => {
    const src = readFileSync(join(__dirname, "..", "line-watch-eval-server.ts"), "utf8").split(/\r?\n/);
    const i = src.findIndex((l) => l.startsWith("export async function evaluateLineWatchTurns("));
    const j = src.findIndex((l, k) => k > i && l.startsWith("async function evaluateLineWatchTurnsIn("));
    assert.ok(i > 0 && j > i, `${i} ${j}`);
    const body = src.slice(i, j).join("\n");
    assert.ok(/loadRolloutOverrides\(Date\.now\(\), \{ fresh: true \}\)\.catch\(\(\) => null\)/.test(body));
    assert.ok(/if \(!overrides\) return evaluateLineWatchTurnsIn\(sb, opt\)/.test(body));
    assert.ok(/conversationId: null/.test(body));
  });
  console.log(`\nline-watch-eval-stage: ${pass} pass / ${fail} fail`);
  if (fail) process.exit(1);
})();
