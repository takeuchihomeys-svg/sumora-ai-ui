// app/lib/__tests__/brain-shadow.test.ts — 影の比べの決まり（2026-12-06 作業員A）
//   実行: npx tsx app/lib/__tests__/brain-shadow.test.ts
import assert from "node:assert/strict";
import { actionCodeOf, staffActionsOf, hitOf, outcomeOf, shadowVerdictOf, pickShadowTarget, shadowBudgetStop } from "../brain-shadow";
import { runWithSwitchStage, brainShadowPreflightStop, BrainShadowPreflightStop, brainShadowNow, type SwitchStageCtx, type BrainShadowCtx } from "../switch-stage";

let pass = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve(fn()).then(() => { pass++; console.log(`  OK  ${name}`); });

(async () => {
  await t("一手の符号（試験と同じ）", () => {
    assert.equal(actionCodeOf({ reply_mode: "aix", action: "property_check_result", check_pattern: "available" }), "AIX:property_check_result/available");
    assert.equal(actionCodeOf({ reply_mode: "aix", action: "viewing_invite" }), "AIX:viewing_invite");
    assert.equal(actionCodeOf({ reply_mode: "auto_reply", action: "" }), "返信");
    assert.equal(actionCodeOf(null), "返信");
  });
  await t("実際の一手: 押した AIX の順＋手打ちがあれば返信", () => {
    assert.deepEqual(staffActionsOf([{ aix_type: "property_check_result", check_pattern: "available" }], [{ text: "x" }]), ["AIX:property_check_result/available", "返信"]);
    assert.deepEqual(staffActionsOf(null, []), []);
  });
  await t("当たり: AIX は種類・ピッカーは両方ある時だけ", () => {
    assert.ok(hitOf("AIX:property_check_result", ["AIX:property_check_result/available"]));
    assert.ok(!hitOf("AIX:property_check_result/unavailable", ["AIX:property_check_result/available"]));
    assert.ok(hitOf("返信", ["AIX:viewing_invite", "返信"]));
    assert.ok(!hitOf("返信", []));
  });
  await t("番の判定: closer／farther／same／unknown", () => {
    assert.equal(outcomeOf("返信", "AIX:viewing_invite", ["AIX:viewing_invite"]).outcome, "closer");
    assert.equal(outcomeOf("AIX:viewing_invite", "返信", ["AIX:viewing_invite"]).outcome, "farther");
    assert.equal(outcomeOf("返信", "返信", ["返信"]).outcome, "same");
    assert.equal(outcomeOf("返信", "AIX:x", []).outcome, "unknown");
    assert.equal(outcomeOf("返信", "AIX:x", ["AIX:x"], { postApply: true }).outcome, "unknown");
  });
  await t("数の線（直しごと・7日・違った番だけ）", () => {
    const now = Date.parse("2026-12-10T00:00:00Z");
    const r = (sw: string, outcome: string, differs = true, daysAgo = 1) => ({ switch_name: sw, differs, outcome, created_at: new Date(now - daysAgo * 86_400_000).toISOString() });
    const v = shadowVerdictOf([r("A", "closer"), r("A", "closer"), r("A", "closer"), r("A", "same", false),
      r("B", "farther"), r("B", "farther"), r("B", "closer"),
      r("C", "closer"), r("C", "farther"),
      r("D", "unknown"), r("D", "closer", true, 9)], now);
    const by = Object.fromEntries(v.map((x) => [x.switch_name, x.verdict]));
    assert.deepEqual(by, { A: "promote", B: "stop", C: "split", D: "few" });
  });
  await t("回す直しの選び: on・上限の内・本番で既に on は外す・priority の順", () => {
    const tg = [
      { switch_name: "X", stage: "on", priority: 2, max_per_day: 5, target_mark: null },
      { switch_name: "Y", stage: "on", priority: 1, max_per_day: 2, target_mark: null },
      { switch_name: "Z", stage: "off", priority: 0, max_per_day: 9, target_mark: null },
      { switch_name: "W", stage: "on", priority: 0, max_per_day: 9, target_mark: null },
    ];
    assert.equal(pickShadowTarget(tg, new Map(), (n) => n !== "W")?.switch_name, "Y");
    assert.equal(pickShadowTarget(tg, new Map([["Y", 2]]), (n) => n !== "W")?.switch_name, "X");
    assert.equal(pickShadowTarget(tg, new Map([["Y", 2], ["X", 5]]), (n) => n !== "W"), null);
  });
  await t("費用の関所 $3", () => { assert.equal(shadowBudgetStop(2.99, {}), false); assert.equal(shadowBudgetStop(3, {}), true); assert.equal(shadowBudgetStop(4, { BRAIN_SHADOW_DAILY_USD: "5" }), false); });
  await t("下見の止め: 影の入れ物の時だけ印を持って止める・入れ物に印が残る", () => {
    brainShadowPreflightStop({ a: 1 }); // 入れ物の外＝何もしない
    const pre: BrainShadowCtx = { readOnly: true, preflight: true };
    const ctx = { conversationId: "c", overrides: [], loadedAt: 0, fellBack: false, shadow: pre } as unknown as SwitchStageCtx;
    assert.throws(() => runWithSwitchStage(ctx, () => brainShadowPreflightStop({ b: 1, a: 2, z: 0 })), (e: unknown) => e instanceof BrainShadowPreflightStop && e.marks.join(",") === "a,b");
    assert.deepEqual(pre.marks, ["a", "b"]);
    const ctx2 = { ...ctx, shadow: { readOnly: true, preflight: false } } as unknown as SwitchStageCtx;
    runWithSwitchStage(ctx2, () => brainShadowPreflightStop({ a: 1 })); // 本回しは止めない
    assert.equal(runWithSwitchStage(ctx2, () => (globalThis as { __brainShadowReadOnly?: () => boolean }).__brainShadowReadOnly?.()), true);
    assert.equal((globalThis as { __brainShadowReadOnly?: () => boolean }).__brainShadowReadOnly?.(), false);
    assert.equal(brainShadowNow(), null);
  });
  await t("書き込みの包み: 影の流れだけ書き込みを送らない・読み・rpc・費用の記録は通す・影の外は素通し", async () => {
    const { shadowWriteGuard } = await import("../shadow-write-guard");
    const sent: string[] = [];
    const raw = (async (input: RequestInfo | URL, init?: RequestInit) => { sent.push(`${init?.method ?? "GET"} ${String(input)}`); return new Response("{}"); }) as typeof fetch;
    const f = shadowWriteGuard(raw);
    const ctx = { conversationId: "c", overrides: [], loadedAt: 0, fellBack: false, shadow: { readOnly: true, preflight: false } } as unknown as SwitchStageCtx;
    await runWithSwitchStage(ctx, async () => {
      assert.equal(await (await f("https://x/rest/v1/conversations?id=eq.1", { method: "PATCH" })).text(), "[]");
      await f("https://x/rest/v1/brain_summaries", { method: "POST" });
      await f("https://x/rest/v1/messages?select=*");
      await f("https://x/rest/v1/rpc/match_examples", { method: "POST" });
      await f("https://x/rest/v1/llm_usage_logs", { method: "POST" });
    });
    await f("https://x/rest/v1/conversations?id=eq.1", { method: "PATCH" });
    assert.deepEqual(sent, ["GET https://x/rest/v1/messages?select=*", "POST https://x/rest/v1/rpc/match_examples", "POST https://x/rest/v1/llm_usage_logs", "PATCH https://x/rest/v1/conversations?id=eq.1"]);
  });
  console.log(`brain-shadow: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
