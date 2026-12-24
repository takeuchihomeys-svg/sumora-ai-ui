// app/lib/knowledge-usage.ts の単体テスト（RPC は偽物・DB なし）
// 実行: npx tsx --test app/lib/__tests__/knowledge-usage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { knowledgeUsageTableOn, recordKnowledgeUsage, foldKnowledgeUsage, FOLD_PLAN } from "../knowledge-usage";

function fakeRpc(fail: Record<string, string> = {}) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => {
    calls.push({ fn, args });
    return { data: fn === "fold_knowledge_usage" ? 7 : null, error: fail[fn] ? { message: fail[fn] } : null };
  };
  return { rpc, calls };
}

test("既定 on（11/20）・off で止まる", () => {
  assert.equal(knowledgeUsageTableOn({}), true);
  assert.equal(knowledgeUsageTableOn({ KNOWLEDGE_USAGE_TABLE: "off" }), false);
});

test("off: 今まで通り increment_knowledge_used_count（重複は1つ・空は除く）", async () => {
  const f = fakeRpc();
  assert.equal(await recordKnowledgeUsage(f.rpc, ["a", "b", "a", "", null], { KNOWLEDGE_USAGE_TABLE: "off" }), "legacy");
  assert.deepEqual(f.calls, [{ fn: "increment_knowledge_used_count", args: { p_ids: ["a", "b"] } }]);
});

test("on: 小さな表に足す（ai_reply_knowledge は触らない）", async () => {
  const f = fakeRpc();
  assert.equal(await recordKnowledgeUsage(f.rpc, ["a", "b"], { KNOWLEDGE_USAGE_TABLE: "on" }), "table");
  assert.deepEqual(f.calls.map((c) => c.fn), ["increment_knowledge_usage"]);
});

test("on でも関数が無い（migrate の前）・失敗した時は今まで通りに戻す（数えを落とさない）", async () => {
  const f = fakeRpc({ increment_knowledge_usage: "Could not find the function public.increment_knowledge_usage" });
  assert.equal(await recordKnowledgeUsage(f.rpc, ["a"], { KNOWLEDGE_USAGE_TABLE: "on" }), "legacy");
  assert.deepEqual(f.calls.map((c) => c.fn), ["increment_knowledge_usage", "increment_knowledge_used_count"]);
});

test("空の id は呼ばない・両方失敗は failed", async () => {
  const f = fakeRpc();
  assert.equal(await recordKnowledgeUsage(f.rpc, [], { KNOWLEDGE_USAGE_TABLE: "on" }), "none");
  assert.equal(f.calls.length, 0);
  const g = fakeRpc({ increment_knowledge_usage: "x", increment_knowledge_used_count: "y" });
  assert.equal(await recordKnowledgeUsage(g.rpc, ["a"], { KNOWLEDGE_USAGE_TABLE: "on" }), "failed");
});

test("書き戻し: 戻した行の数・関数が無い時はエラーにしない", async () => {
  assert.deepEqual(await foldKnowledgeUsage(fakeRpc().rpc), { folded: 7, error: null, rounds: 1 });
  assert.deepEqual(await foldKnowledgeUsage(fakeRpc({ fold_knowledge_usage: "Could not find the function public.fold_knowledge_usage" }).rpc), { folded: 0, error: null, rounds: 1 });
  assert.deepEqual(await foldKnowledgeUsage(fakeRpc({ fold_knowledge_usage: "timeout" }).rpc), { folded: 0, error: "timeout", rounds: 1 });
});

// 2026-12-24 統括役（KB b072a32c）: 区切って繰り返す
function seqRpc(batches: Array<number | string>, noArgOld?: number) {
  const calls: Array<Record<string, unknown> | undefined> = [];
  let i = 0;
  const rpc = async (_fn: string, args?: Record<string, unknown>) => {
    calls.push(args);
    if (!args && noArgOld !== undefined) return { data: noArgOld, error: null };
    const b = batches[Math.min(i++, batches.length - 1)];
    return typeof b === "string" ? { data: null, error: { message: b } } : { data: b, error: null };
  };
  return { rpc, calls };
}

test("書き戻し: 1回の数が p_limit より小さくなるまで繰り返す（残りは無し）", async () => {
  const f = seqRpc([100, 100, 30]);
  assert.deepEqual(await foldKnowledgeUsage(f.rpc, { limit: 100 }), { folded: 230, error: null, rounds: 3 });
  assert.deepEqual(f.calls, [{ p_limit: 100 }, { p_limit: 100 }, { p_limit: 100 }]);
});

test("書き戻し: 回数の上限・時間の上限で止める（残りは次の回へ）", async () => {
  assert.deepEqual(await foldKnowledgeUsage(seqRpc([100]).rpc, { limit: 100, maxRounds: 3 }), { folded: 300, error: null, rounds: 3 });
  let t = 0;
  const clock = () => (t += 30_000);
  // 時計は呼ぶたびに 30秒進む: 1回目の後は 30秒（続ける）・2回目の後は 60秒（止める）
  assert.deepEqual(await foldKnowledgeUsage(seqRpc([100]).rpc, { limit: 100, budgetMs: 40_000, nowMs: clock }), { folded: 200, error: null, rounds: 2 });
});

test("書き戻し: 途中で落ちたら、それまでの数と誤りを返す", async () => {
  assert.deepEqual(await foldKnowledgeUsage(seqRpc([100, "canceling statement due to statement timeout"]).rpc, { limit: 100 }),
    { folded: 100, error: "canceling statement due to statement timeout", rounds: 2 });
});

test("書き戻し: 引数つきの関数がまだ無い DB では、引数なしの今まで通りに1回だけ戻す", async () => {
  const f = seqRpc(["Could not find the function public.fold_knowledge_usage(p_limit) in the schema cache"], 7);
  assert.deepEqual(await foldKnowledgeUsage(f.rpc), { folded: 7, error: null, rounds: 1 });
  assert.deepEqual(f.calls, [{ p_limit: FOLD_PLAN.inNightly.limit }, undefined]);
});

test("migrate-schema に表と2つの関数・書き戻しは消す前", () => {
  const src = readFileSync("app/api/migrate-schema/route.ts", "utf8");
  assert.ok(/CREATE TABLE IF NOT EXISTS knowledge_usage \(/.test(src));
  assert.ok(/CREATE OR REPLACE FUNCTION increment_knowledge_usage\(p_ids UUID\[\]\)/.test(src));
  // 2026-12-24: 1回に回す件数の引数と SKIP LOCKED（KB b072a32c）・引数なしの古い版は消す
  assert.ok(/DROP FUNCTION IF EXISTS fold_knowledge_usage\(\);/.test(src));
  assert.ok(/CREATE OR REPLACE FUNCTION fold_knowledge_usage\(p_limit integer DEFAULT 100\)/.test(src));
  assert.ok(/FOR UPDATE SKIP LOCKED/.test(src));
  // 書き戻しは used_count=0 の行を消す前（update-knowledge の cron の最初）
  const cron = readFileSync("app/api/cron/update-knowledge/route.ts", "utf8");
  const fold = cron.indexOf("foldKnowledgeUsage("), del = cron.indexOf('.eq("used_count", 0)');
  assert.ok(fold > 0 && fold < del, `fold ${fold} < delete ${del}`);
});

test("書き戻しの割り振り: 1回は 8秒の上限の中・毎晩の仕事の中は今までの1回分まで・書き戻しだけの回は 60秒の中", () => {
  // 1行の重さの最悪 50ms（12/24 22時の ROLLBACK の測り 100行 5.04秒）・PostgREST の statement_timeout 8秒（pg_roles authenticator）
  const worstRowMs = 50, stmtTimeoutMs = 8_000;
  for (const p of [FOLD_PLAN.inNightly, FOLD_PLAN.own]) assert.ok(p.limit * worstRowMs <= stmtTimeoutMs / 2, `1回 ${p.limit * worstRowMs}ms`);
  // 時間の上限の後に始めた1回が最悪まで延びても: 毎晩の仕事の中は 8秒（今まで落ちていた1回と同じ）まで・書き戻しだけの回は 55秒まで
  assert.ok(FOLD_PLAN.inNightly.budgetMs + FOLD_PLAN.inNightly.limit * worstRowMs <= 8_000);
  assert.ok(FOLD_PLAN.own.budgetMs + FOLD_PLAN.own.limit * worstRowMs <= 55_000);
  // 書き戻しだけの回の最悪の数（時間で止まる）が1日に増える数（約280行）の2倍以上
  const worstRounds = Math.min(FOLD_PLAN.own.maxRounds, Math.floor(FOLD_PLAN.own.budgetMs / (FOLD_PLAN.own.limit * worstRowMs)) + 1);
  assert.ok(worstRounds * FOLD_PLAN.own.limit >= 2 * 280, `最悪 ${worstRounds * FOLD_PLAN.own.limit}行`);
});

test("書き戻しだけの回: route がある・cron の記録で包む・02:30 の毎晩の仕事より先に動く", () => {
  const src = readFileSync("app/api/cron/fold-knowledge-usage/route.ts", "utf8");
  assert.ok(/withCronLog\("fold-knowledge-usage", handleGET\)/.test(src));
  assert.ok(/FOLD_PLAN\.own\)/.test(src));
  assert.ok(/export const maxDuration = 60;/.test(src));
  const cron = readFileSync("app/api/cron/update-knowledge/route.ts", "utf8");
  assert.ok(/FOLD_PLAN\.inNightly\)/.test(cron));
  const crons = (JSON.parse(readFileSync("vercel.json", "utf8")).crons ?? []) as Array<{ path: string; schedule: string }>;
  const at = (path: string): number => {
    const c = crons.find((x) => x.path === path);
    assert.ok(c, path);
    const [m, h] = c.schedule.split(" ").map(Number);
    return h * 60 + m;
  };
  assert.ok(at("/api/cron/fold-knowledge-usage") < at("/api/cron/update-knowledge"));
  assert.ok(crons.length <= 100, `crons ${crons.length}`);
});
