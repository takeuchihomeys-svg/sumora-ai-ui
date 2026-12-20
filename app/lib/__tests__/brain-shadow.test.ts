// app/lib/__tests__/brain-shadow.test.ts — 影の比べの決まり（2026-12-06 作業員A）
//   実行: npx tsx app/lib/__tests__/brain-shadow.test.ts
import assert from "node:assert/strict";
import { actionCodeOf, staffActionsOf, hitOf, outcomeOf, shadowVerdictOf, pickShadowTarget, shadowBudgetStop, shadowCandidates, pickShadowTargetByMarks, pickShadowTargetsByMarks, SHADOW_PER_TURN_MAX, shadowMarkedFor, SHADOW_NO_MARK_NAME, shadowOutMarksOf } from "../brain-shadow";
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
  // 2026-12-09 作業員D（BRAIN_SHADOW_MULTI_PREFLIGHT）: 下見で候補をまとめて on にし、印の出た対象から選ぶ
  const T = (switch_name: string, priority: number, target_mark: string | null, max_per_day = 6, stage = "on") => ({ switch_name, stage, priority, max_per_day, target_mark });
  const tg7 = [T("APPLY_ROUTE_BACKPLAN", 2, "route_backplan", 10), T("PREF_MAP_BRAIN", 2, "pref_map_material"), T("VIEWED_STATE_LINE", 2, "viewed_state"),
    T("MOVE_IN_LATER_STATE_LINE", 2, "move_in_later_state"), T("OLD", 1, "old_mark", 6, "off"), T("ON_IN_PROD", 1, "x")];
  await t("multi: 候補は stage on・段が off・上限の内だけ（priority→今日の数の順）", () => {
    const c = shadowCandidates(tg7, new Map([["APPLY_ROUTE_BACKPLAN", 3], ["VIEWED_STATE_LINE", 6]]), (n) => n !== "ON_IN_PROD");
    assert.deepEqual(c.map((x) => x.switch_name), ["PREF_MAP_BRAIN", "MOVE_IN_LATER_STATE_LINE", "APPLY_ROUTE_BACKPLAN"]);
    // 印の無い番の行の名前は候補に入らない
    assert.deepEqual(shadowCandidates([T(SHADOW_NO_MARK_NAME, 0, null)], new Map(), () => true), []);
  });
  await t("multi: 印の出た候補から選ぶ・出なければ null・target_mark 無しは印が1つでもあれば", () => {
    const c = shadowCandidates(tg7, new Map(), (n) => n !== "ON_IN_PROD");
    // 先頭（APPLY_ROUTE_BACKPLAN）の印が無くても、印の出た候補を拾う（今までは番ごと捨てていた）
    assert.equal(pickShadowTargetByMarks(c, ["viewed_state", "cs_core"])?.switch_name, "VIEWED_STATE_LINE");
    assert.equal(pickShadowTargetByMarks(c, ["move_in_later_state", "route_backplan"])?.switch_name, "APPLY_ROUTE_BACKPLAN");
    assert.equal(pickShadowTargetByMarks(c, ["cs_core"]), null);
    assert.equal(pickShadowTargetByMarks(c, []), null);
    assert.ok(shadowMarkedFor({ target_mark: null }, ["a"]));
    assert.ok(!shadowMarkedFor({ target_mark: null }, []));
  });
  await t("multi-target: 印の出た対象を最大3つ・target_mark のある物を先に・1番は pickShadowTargetByMarks と同じ", () => {
    const c = shadowCandidates(tg7, new Map(), (n) => n !== "ON_IN_PROD");
    const marks = ["viewed_state", "route_backplan", "move_in_later_state", "pref_map"];
    const got = pickShadowTargetsByMarks(c, marks);
    assert.ok(got.length <= SHADOW_PER_TURN_MAX && got.length >= 1);
    assert.equal(got[0].switch_name, pickShadowTargetByMarks(c.filter((x) => !!x.target_mark), marks)?.switch_name);
    assert.ok(got.every((x) => shadowMarkedFor(x, marks)));
    assert.equal(new Set(got.map((x) => x.switch_name)).size, got.length);
    assert.equal(pickShadowTargetsByMarks(c, marks, 1).length, 1);
    assert.deepEqual(pickShadowTargetsByMarks(c, []), []);
    // 印の名前の無い候補は後ろ
    const loose = [{ ...c[0], switch_name: "LOOSE", target_mark: null }, ...c];
    const g2 = pickShadowTargetsByMarks(loose, marks, 10);
    assert.equal(g2[g2.length - 1].switch_name, "LOOSE");
  });
  await t("multi: 印の無い番の行は判定の数に入れない", () => {
    const now = Date.parse("2026-12-09T00:00:00Z");
    const v = shadowVerdictOf([{ switch_name: SHADOW_NO_MARK_NAME, differs: null, outcome: null, created_at: "2026-12-08T00:00:00Z" },
      { switch_name: "A", differs: true, outcome: "closer", created_at: "2026-12-08T00:00:00Z" }], now);
    assert.deepEqual(v.map((x) => x.switch_name), ["A"]);
  });
  await t("multi: off（既定）は今までどおり pickShadowTarget の1つ（印を見ずに選ぶ）", () => {
    assert.equal(pickShadowTarget(tg7, new Map(), (n) => n !== "ON_IN_PROD")?.switch_name, "APPLY_ROUTE_BACKPLAN");
  });
  await t("②の出口の印: out:<印>・cct_off／cct_on を下見の印の後ろに", () => {
    assert.deepEqual(shadowOutMarksOf(["cond_object_cand"], { material_marks: { cond_object_source: 1, z: 0, a: 2 }, condition_change_type: null }, { condition_change_type: "equip_add" }),
      ["cond_object_cand", "out:a", "out:cond_object_source", "cct_off:equip_add", "cct_on:null"]);
    assert.deepEqual(shadowOutMarksOf([], null, null), ["cct_off:null", "cct_on:null"]);
  });
  // 2026-12-16 作業員W3: SHADOW_DS_SKIP_LABEL（既定 off）・門で回さなかった行の名前を分ける
  {
    const { shadowSkipRowName, SHADOW_DS_SKIP_NAME, SHADOW_NOT_TARGET_NAMES } = require("../brain-shadow") as typeof import("../brain-shadow");
    assert.equal(shadowSkipRowName(SHADOW_NO_MARK_NAME, { multi: true, on: false }), SHADOW_NO_MARK_NAME, "off は今の名前のまま"); pass++;
    assert.equal(shadowSkipRowName(SHADOW_NO_MARK_NAME, { multi: true, on: true }), SHADOW_DS_SKIP_NAME, "on・multi は分ける"); pass++;
    assert.equal(shadowSkipRowName("PREF_MAP_BRAIN", { multi: false, on: true }), "PREF_MAP_BRAIN", "1対象の行は対象の名前のまま"); pass++;
    assert.equal(shadowSkipRowName("PREF_MAP_BRAIN", { multi: true, on: true }), "PREF_MAP_BRAIN", "名前が決まった後は変えない"); pass++;
    assert.ok(SHADOW_NOT_TARGET_NAMES.has(SHADOW_DS_SKIP_NAME) && SHADOW_NOT_TARGET_NAMES.has(SHADOW_NO_MARK_NAME)); pass++;
    const cands = shadowCandidates([{ switch_name: SHADOW_DS_SKIP_NAME, stage: "on", priority: 0, max_per_day: 9, target_mark: null } as never, { switch_name: "X", stage: "on", priority: 1, max_per_day: 9, target_mark: null } as never], new Map(), () => true);
    assert.deepEqual(cands.map((c) => c.switch_name), ["X"], "門の行の名前は候補にならない"); pass++;
  }
  console.log(`brain-shadow: ${pass} pass / 0 fail`);
})().catch((e) => { console.error("NG", e); process.exit(1); });
