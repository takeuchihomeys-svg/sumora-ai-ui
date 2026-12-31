// scripts/lib/__tests__/decision-bridge.test.ts — 夜の決めの数えの台帳の行の無い決めを柱3 の束にする決まりの試験（台帳 #1881 ②④・KB 931ffc7f）
import assert from "node:assert/strict";
import { decisionBundles, decisionBundleHead, decisionBundleTitle, decisionBundleNext, decisionBundlePatch, isDecisionBlockStart, floatingTotal, BRIDGE_TOP, DECISION_BRIDGE_HEAD, type BridgeInput } from "../decision-bridge";
import { bridgeInputsOf, decisionBridgeLine, syncDecisionBundles } from "../decision-bridge-run";
import type { SupabaseClient } from "@supabase/supabase-js";
import { IMPROVE_FLOW_BOTTLENECKS, MECHANISM_PARTS, type FlowFacts } from "../improve-flow-bottlenecks";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };
const I = (kbId: string | null, days: number | null, ledger: number[] = [], x: Partial<BridgeInput> = {}): BridgeInput => ({ kbId, title: `【決定】決め ${kbId ?? "記憶"}`, days, ledger, ...x });

t("宙に浮いた決め＝台帳の行が1本も無く設計知見の id のある物・古い順・止めの向きの★と記憶の決めは入れない・0 の分けも返す", () => {
  const bs = decisionBundles({
    not_built: [I("aaaaaaaa-1", 3), I("bbbbbbbb-1", 30), I(null, 50)],
    built_off: [I("cccccccc-1", 10, [1844]), I("dddddddd-1", 5), I("eeeeeeee-1", 40, [], { offHint: true })],
    partial: [I("ffffffff-1", 2, [1700])],
  });
  assert.deepEqual(bs.map((b) => [b.kind, b.all, b.floating.map((x) => x.id8)]), [
    ["not_built", 3, ["bbbbbbbb", "aaaaaaaa"]],
    ["built_off", 3, ["dddddddd"]],
    ["partial", 1, []],
  ]);
  assert.equal(floatingTotal(bs), 3);
  assert.equal(bs[0].floating[0].title, "決め bbbbbbbb-1", "題の【…】は外す");
});

t("束の題は毎晩同じ頭（重ねない）・件数を題に（柱の並べが数える）・next は古い順の上位と、やる事3つ", () => {
  const b = decisionBundles({ not_built: Array.from({ length: BRIDGE_TOP + 3 }, (_, i) => I(`${String(i).padStart(8, "0")}-x`, 100 - i)), built_off: [], partial: [] })[0];
  const title = decisionBundleTitle(b);
  assert.ok(title.startsWith(decisionBundleHead("not_built")));
  assert.ok(title.startsWith(DECISION_BRIDGE_HEAD));
  assert.match(title, /決め 15本のうち台帳の行の無い 15本/);
  const nx = decisionBundleNext(b, "12/27 02:00");
  assert.match(nx, /^\[12\/27 02:00 夜の数え・#1881 ②\] 台帳の行の無い決め 15本（古い順）: 00000000（100日）/);
  assert.match(nx, /・ほか 3本｜やる事: 1本ずつ ①作る物がある/);
  assert.match(nx, /札「決まりだけ」/); assert.match(nx, /kb-retire/);
});

t("夜の数えの結果から入力を作る: 作っていない物は作った日から日数・止めたままは数えの日数・台帳の行はそのまま", () => {
  const now = Date.parse("2026-12-26T12:00:00Z");
  const inp = bridgeInputsOf({
    notBuilt: [{ d: { kbId: "aaaaaaaa-1", title: "決め A", createdAt: "2026-12-20T12:00:00Z" }, v: { ledger: [] } }],
    offByAge: [{ d: { kbId: "bbbbbbbb-1", title: "決め B" }, v: { ledger: [12], offHint: true }, days: 9 }],
    partial: [],
  }, now);
  assert.deepEqual(inp.not_built[0], { kbId: "aaaaaaaa-1", title: "決め A", days: 6, ledger: [], offHint: undefined });
  assert.deepEqual(inp.built_off[0], { kbId: "bbbbbbbb-1", title: "決め B", days: 9, ledger: [12], offHint: true });
  assert.match(decisionBridgeLine({ floating: 2, byKind: { not_built: 1, built_off: 1, partial: 0 }, created: [1900], updated: [], closed: [] }), /台帳の行の無い決め 2本（作っていない 1・作ったまま off 1・一部だけ 0）を柱3 の束に（作った 1: #1900/);
});

t("流れの点検 decision_floating: 0＝緑・1本でも＝赤・2日より古い＝赤（止まっている）・無い＝？／部品③ に結ぶ", () => {
  const now = Date.parse("2026-12-27T00:30:00Z");
  const row = IMPROVE_FLOW_BOTTLENECKS.find((r) => r.id === "decision_floating")!;
  const f = (x: Partial<FlowFacts>) => ({ nowMs: now, ...x }) as FlowFacts;
  assert.equal(row.ledgerItem, 1881);
  assert.equal(row.judge(f({ decisionFloating: null })).state, "unknown");
  assert.equal(row.judge(f({ decisionFloating: { value: 0, n: 1850, day: "2026-12-27" } })).state, "ok");
  const b = row.judge(f({ decisionFloating: { value: 120, n: 1850, day: "2026-12-27" } }));
  assert.equal(b.state, "bad"); assert.match(b.why, /台帳の行の無い決め 120本（決め 1850本のうち/);
  assert.match(row.judge(f({ decisionFloating: { value: 0, n: 1850, day: "2026-12-23" } })).why, /から止まっている/);
  assert.ok(MECHANISM_PARTS.find((p) => p.no === "③")!.rows.includes("decision_floating"));
});

// ── 2026-12-31 作業員W2（#1874・統括役 12/31 14時台「同じ穴が、決めの結び scripts/lib/decision-bridge-run.ts にもあります」）──
const SEN = "【線】core:decision_floating ≦ 0";
const OLD_DEC = "[12/30 02:00 夜の数え・#1881 ②] 台帳の行の無い決め 2本（古い順）: aaaaaaaa（9日）古い決め｜やる事: 1本ずつ";
t("結びの塊: 毎晩の行と閉じる時の行の頭は始まりの印に当たり、線と人の行は当たらない", () => {
  const b = decisionBundles({ not_built: [I("aaaaaaaa-1", 3)], built_off: [], partial: [] })[0];
  assert.ok(isDecisionBlockStart(decisionBundleNext(b, "12/31 02:00").split("\n")[0]));
  assert.ok(isDecisionBlockStart("[12/31 02:00 夜の数え・#1881 ②] 台帳の行の無い決めが 0本になったので閉じた（本番の数: 夜の数えの 3本のうち行の無い物 0）"));
  assert.ok(isDecisionBlockStart(OLD_DEC));
  for (const l of [SEN, "[12/31 15:10 作業員W2] 書面", " [12/30 02:00 夜の数え・#1881 ②] 台帳の行の無い決め"]) assert.ok(!isDecisionBlockStart(l), l);
});
t("結びの書く物: 作り中・試験中の行は頭の【線】と持ち主の行を残して塊だけ替え、updated_at を持たない・todo と新しい行は持つ", () => {
  const b = decisionBundles({ not_built: [I("aaaaaaaa-1", 3)], built_off: [], partial: [] })[0];
  const iso = "2026-12-30T17:00:00.000Z";
  const block = decisionBundleNext(b, "12/31 02:00");
  const prev = `${SEN}\n[12/31 15:10 作業員W2] 書面\n${OLD_DEC}`;
  const p = decisionBundlePatch(b, "12/31 02:00", { stage: "testing", next_step: prev }, iso);
  assert.deepEqual(p, { title: decisionBundleTitle(b), next_step: `${SEN}\n[12/31 15:10 作業員W2] 書面\n${block}` });
  assert.deepEqual(decisionBundlePatch(b, "12/31 02:00", { stage: "todo", next_step: OLD_DEC }, iso), { title: decisionBundleTitle(b), next_step: block, updated_at: iso });
  assert.deepEqual(decisionBundlePatch(b, "12/31 02:00", null, iso), { title: decisionBundleTitle(b), next_step: block, updated_at: iso });
  assert.equal(decisionBundlePatch(b, "12/31 02:00", { stage: "testing", next_step: p.next_step }, iso).next_step, p.next_step, "冪等");
});
type FakeCall = { table: string; ops: Array<[string, unknown[]]> };
const fakeLedger = (answer: (c: FakeCall) => unknown): { sb: SupabaseClient; calls: FakeCall[] } => {
  const calls: FakeCall[] = [];
  const sb = {
    from(table: string) {
      const c: FakeCall = { table, ops: [] };
      calls.push(c);
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") return (okFn: (v: unknown) => void) => okFn(answer(c));
          return (...args: unknown[]) => { c.ops.push([String(prop), args]); return chain; };
        },
      });
      return chain;
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
};
const hasOp = (c: FakeCall, m: string) => c.ops.some(([k]) => k === m);
const argOf = (c: FakeCall, m: string) => c.ops.find(([k]) => k === m)?.[1] ?? [];
const asyncTests: Array<[string, () => Promise<void>]> = [];
asyncTests.push(["夜の結び（台本）: 試験中の束は線と人の行を残して塊だけ替え updated_at を送らない・0 になった作り中の束は線を残して閉じる（閉じる時の updated_at は送る）", async () => {
  const open = [
    { id: 1911, title: `${decisionBundleHead("not_built")}決め 1本のうち台帳の行の無い 1本）— …`, parent_id: 1778, stage: "testing", next_step: `${SEN}\n[12/31 15:10 作業員W2] 書面\n${OLD_DEC}` },
    { id: 1912, title: `${decisionBundleHead("built_off")}決め 1本のうち台帳の行の無い 1本）— …`, parent_id: 1778, stage: "building", next_step: `${SEN}\n${OLD_DEC}` },
  ];
  const { sb, calls } = fakeLedger((c) => {
    if (hasOp(c, "update")) return { error: null };
    if (hasOp(c, "insert")) return { data: { id: 9001 }, error: null };
    if (hasOp(c, "like")) return { data: open, error: null };
    return { data: [], error: null };
  });
  const run = await syncDecisionBundles(sb, {
    notBuilt: [{ d: { kbId: "aaaaaaaa-1111", title: "【決定】決め A", createdAt: "2026-12-20T00:00:00Z" }, v: { ledger: [] }, days: 5 }],
    offByAge: [{ d: { kbId: "bbbbbbbb-2222", title: "【決定】決め B" }, v: { ledger: [1844] }, days: 3 }],
    partial: [],
  });
  assert.deepEqual([run.updated, run.closed, run.created, run.error], [[1911], [1912], [], undefined]);
  assert.ok(String(argOf(calls.find((c) => hasOp(c, "like"))!, "select")[0]).split(",").includes("next_step"), "束の行の next_step と段を読む");
  const ups = calls.filter((c) => hasOp(c, "update"));
  const patchOf = (id: number) => (argOf(ups.find((c) => argOf(c, "eq")[1] === id)!, "update")[0] ?? {}) as Record<string, unknown>;
  const p1 = patchOf(1911), p2 = patchOf(1912);
  assert.ok(String(p1.next_step).startsWith(`${SEN}\n[12/31 15:10 作業員W2] 書面\n[`), String(p1.next_step).slice(0, 80));
  assert.match(String(p1.next_step), /台帳の行の無い決め 1本（古い順）: aaaaaaaa（5日）決め A/);
  assert.ok(!String(p1.next_step).includes("12/30 02:00"), "前の塊は残らない");
  assert.ok(!("updated_at" in p1), "試験中の束の行の updated_at は進めない");
  assert.equal(p2.stage, "done");
  assert.ok("updated_at" in p2, "閉じる時の updated_at は今のまま");
  const n2 = String(p2.next_step).split("\n");
  assert.equal(n2[0], SEN, "閉じても頭の線は残る");
  assert.match(n2[n2.length - 1], /台帳の行の無い決めが 0本になったので閉じた（本番の数: 夜の数えの 1本のうち行の無い物 0）$/);
  assert.ok(!String(p2.next_step).includes("12/30 02:00"), "前の塊は残らない");
}]);

(async () => {
  for (const [name, fn] of asyncTests) { await fn(); ok++; void name; }
  console.log(`decision-bridge（決めの台帳への橋）: ok ${ok}`);
})().catch((e) => { console.error(e); process.exit(1); });
