// 2027-01-01 作業員W2（台帳 #2178・統括役 01/01 10時台「朝の1行は weakness-bridge の行に足してよい。つなぎは別のコミットにする」）: 弱い所の束に直近の夜の数を並べる試験
// 実行: npx tsx scripts/lib/__tests__/weakness-bridge-recent.test.ts（全 PASS で exit 0・DB と LLM は使わない）
//   縛る物: ①行ごとの「直近14日 N回」と出所の注・並びは通算のまま ②並びの外で直近に出ている物（多い順・3つまで・0回は出さない）
//   ③夜の記録が無い・止めた時は前と同じ字（1字も変えない）④塊の頭は始まりの印のまま・【線】を持たない・2回当てても同じ
//   ⑤朝の1行の上位（全部の束・多い順・0回なし）と尾の字 ⑥切替（既定 on・=off）⑦台本: 夜の入口の記録を窓と数の道だけ読み、束と朝の1行に渡す・
//   止めた時は読まない・読めない時は束を前と同じ字で書く・下見でも数は出す
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isWeakBlockStart, weakBundleNext, weakBundlePatch, weakRecentCountsOn, weakRecentNote, weakRecentOn, weakRecentTop, weaknessBundles, WEAK_OUTSIDE_MAX, type WeakRecent, type WeakRow } from "../weakness-bridge";
import { loadWeakRecent, syncWeaknessBundles, weakBridgeLine, weakRecentTail } from "../weakness-bridge-run";
import { NIGHT_COUNTS_CRON, NIGHT_LOG_SELECT } from "../weakness-night-counts";
import { mergeAutoBlock, MERGE_LINE_MARK } from "../ledger-next-merge";

let n = 0;
const ok = (c: boolean, m: string) => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string) => { assert.deepEqual(a, b, m); n++; };
const D = 86_400_000;

const now = Date.parse("2027-01-02T00:00:00.000Z");
const seen = "2027-01-01T10:00:00.000Z";
const row = (key: string, occ: number, area = "brain"): WeakRow => ({ key, title: `題 ${key}`, area, status: "open", occurrences: occ, last_seen: seen });
// 上位10件の外に、通算は少ないが直近に多い物（新しい細かい鍵）を置く
const rows: WeakRow[] = [
  ...Array.from({ length: 10 }, (_, i) => row(`unknown:old-${String(i).padStart(2, "0")}`, 1000 - i)),
  row("unknown:fresh-a", 7), row("unknown:fresh-b", 5), row("unknown:fresh-c", 3), row("unknown:fresh-d", 2), row("unknown:quiet", 1),
  row("aix:x", 50, "aix"),
];
const bundles = weaknessBundles(rows, now);
const brain = bundles.find((b) => b.area === "brain")!;
const recent: WeakRecent = { days: 14, nights: 14, filled: 13, missing: 0, hours: 336, byKey: { "unknown:old-00": 0, "unknown:old-01": 4, "unknown:fresh-a": 120, "unknown:fresh-b": 80, "unknown:fresh-c": 80, "unknown:fresh-d": 9, "aix:x": 30 } };

// ① 行ごとの直近の数と注・並びは通算のまま
{
  const nx = weakBundleNext(brain, "01/02 07:03", 10, recent).split("\n");
  ok(isWeakBlockStart(nx[0]), "頭の行は始まりの印のまま");
  ok(nx[0].includes(`（並びは通算の多い順・${weakRecentNote(recent)}）`), nx[0]);
  ok(weakRecentNote(recent) === "直近14日の数は夜の入口の記録 14晩（テストの会話を除く・埋め 13・欠け 0・窓 336時間）", "注の字");
  const items = nx.filter((l) => l.startsWith("・"));
  eq(items.map((l) => l.slice(1, l.indexOf("（"))), Array.from({ length: 10 }, (_, i) => `unknown:old-${String(i).padStart(2, "0")}`), "並びは通算の多い順（直近の数で並べ替えない）");
  ok(items[0] === "・unknown:old-00（1000回・直近14日 0回・最後 01-01）題 unknown:old-00", items[0]);
  ok(items[1].startsWith("・unknown:old-01（999回・直近14日 4回・最後 01-01）"), items[1]);
  ok(items.every((l) => /（\d+回・直近14日 \d+回・最後 \d\d-\d\d）/.test(l)), "全部の行に直近の数（記録に無い鍵は 0回）");
}
// ② 並びの外で直近に出ている物
{
  const nx = weakBundleNext(brain, "01/02 07:03", 10, recent).split("\n");
  const out = nx.filter((l) => l.startsWith("並びの外で直近に出ている物: "));
  eq(out, ["並びの外で直近に出ている物: unknown:fresh-a（直近14日 120回・通算 7回）・unknown:fresh-b（直近14日 80回・通算 5回）・unknown:fresh-c（直近14日 80回・通算 3回）"], "多い順・同じ数は鍵の順・3つまで・0回の鍵は出さない");
  ok(WEAK_OUTSIDE_MAX === 3, "3つまで");
  const none = weakBundleNext(brain, "01/02 07:03", 10, { ...recent, byKey: { "unknown:old-01": 4 } }).split("\n");
  ok(!none.some((l) => l.startsWith("並びの外で")), "並びの外に直近の物が無ければ行を出さない");
  ok(nx.indexOf(out[0]) > nx.findIndex((l) => l.startsWith("・unknown:old-09")), "並びの外の行は並びの後");
}
// ③ 夜の記録が無い・止めた時は前と同じ字
{
  const base = weakBundleNext(brain, "01/02 07:03");
  ok(weakBundleNext(brain, "01/02 07:03", 10, null) === base, "recent なしは前と同じ字");
  ok(weakBundleNext(brain, "01/02 07:03", 10, { ...recent, nights: 0 }) === base, "0晩の時は前と同じ字（0回を並べない）");
  ok(!base.includes("直近14日 ") && !base.includes("並びの外"), "前の字に直近の数は無い");
  ok(!weakRecentOn(null) && !weakRecentOn({ ...recent, nights: 0 }) && weakRecentOn(recent), "出すのは1晩以上の時だけ");
  const p0 = weakBundlePatch(brain, "01/02 07:03", null, "2027-01-02T00:00:00.000Z");
  ok(p0.next_step === base, "weakBundlePatch も recent なしは前と同じ");
}
// ④ 塊の形（始まりの印・【線】なし・冪等）
{
  const iso = "2027-01-02T00:00:00.000Z";
  const SEN = `${MERGE_LINE_MARK}直近14日の x が 0 の朝が2朝続く`;
  const prev = `${SEN}\n[01/01 15:10 作業員W2] 書面\n${weakBundleNext(brain, "01/01 07:03")}`;
  const p = weakBundlePatch(brain, "01/02 07:03", { stage: "building", next_step: prev }, iso, recent);
  ok(p.next_step.startsWith(`${SEN}\n[01/01 15:10 作業員W2] 書面\n今（01/02 07:03 の数え`), "頭の【線】と持ち主の行は残し、塊だけ替える");
  ok(p.next_step.includes("・直近14日 120回") || p.next_step.includes("unknown:fresh-a（直近14日 120回"), "替えた塊に直近の数");
  ok(!p.next_step.includes("01/01 07:03 の数え"), "前の塊は残らない");
  const twice = weakBundlePatch(brain, "01/02 07:03", { stage: "building", next_step: p.next_step }, iso, recent);
  ok(twice.next_step === p.next_step, "2回当てても同じ字");
  const block = weakBundleNext(brain, "01/02 07:03", 10, recent);
  ok(!block.split("\n").some((l) => l.trimStart().startsWith(MERGE_LINE_MARK)), "塊に【線】の行を持たない");
  ok(block.split("\n").slice(1).every((l) => !isWeakBlockStart(l)), "頭の行のほかは始まりの印に当たらない");
  ok(mergeAutoBlock(p.next_step, weakBundleNext(brain, "01/02 07:03"), isWeakBlockStart).endsWith(weakBundleNext(brain, "01/02 07:03")), "数の無い塊に戻しても塊だけ替わる（止めた朝）");
}
// ⑤ 朝の1行の上位と尾
{
  eq(weakRecentTop(bundles, recent), [{ key: "unknown:fresh-a", n: 120, occ: 7 }, { key: "unknown:fresh-b", n: 80, occ: 5 }, { key: "unknown:fresh-c", n: 80, occ: 3 }], "全部の束の開いた行の直近の多い順（同じ数は鍵の順）");
  eq(weakRecentTop(bundles, recent, 10).map((x) => x.key), ["unknown:fresh-a", "unknown:fresh-b", "unknown:fresh-c", "aix:x", "unknown:fresh-d", "unknown:old-01"], "0回は入れない・束をまたぐ");
  eq(weakRecentTop(bundles, { ...recent, byKey: {} }), [], "直近の数が無ければ空");
  const top = weakRecentTop(bundles, recent);
  ok(weakRecentTail({ recent: { ...recent, top } }) === `・${weakRecentNote(recent)}。直近の多い順: unknown:fresh-a 120回（通算 7回）・unknown:fresh-b 80回（通算 5回）・unknown:fresh-c 80回（通算 3回）`, "尾の字");
  ok(weakRecentTail({ recent: { ...recent, byKey: {}, top: [] } }).endsWith("直近の多い順: -"), "上位が無い時は -");
  ok(weakRecentTail({ recent: { ...recent, nights: 0, top: [] } }) === "・直近14日の夜の数はまだ無い（夜の入口の記録 0晩）", "0晩の時");
  ok(weakRecentTail({ recentOff: true }) === "・直近の夜の数は止めている（WEAK_BRIDGE_RECENT_COUNTS=off）", "止めた時");
  ok(weakRecentTail({ recentError: "夜の入口の記録を読めなかった（x）" }) === "・夜の入口の記録を読めなかった（x）", "読めなかった時");
  ok(weakRecentTail({}) === "", "何も無い時は尾なし（前と同じ字）");
  const line = weakBridgeLine({ bundles: 2, created: [], updated: [1874], active: 16, recent: { ...recent, top } });
  ok(line.startsWith("- 弱い所の表の結び: 直近14日に出た 16件を分野 2本の束に（作った 0・更新 1）・直近14日の数は夜の入口の記録 14晩"), line.slice(0, 120));
  ok(weakBridgeLine({ bundles: 2, created: [], updated: [1874], active: 16 }) === "- 弱い所の表の結び: 直近14日に出た 16件を分野 2本の束に（作った 0・更新 1）", "数が無い回は前と同じ字");
}
// ⑥ 切替
{
  ok(weakRecentCountsOn({}) && weakRecentCountsOn({ WEAK_BRIDGE_RECENT_COUNTS: "on" }) && weakRecentCountsOn({ WEAK_BRIDGE_RECENT_COUNTS: "" }), "既定 on");
  ok(!weakRecentCountsOn({ WEAK_BRIDGE_RECENT_COUNTS: "off" }) && !weakRecentCountsOn({ WEAK_BRIDGE_RECENT_COUNTS: " OFF " }), "=off で止める");
}

// ⑦ 台本（偽の DB）
type FakeCall = { table: string; ops: Array<[string, unknown[]]> };
const fake = (answer: (c: FakeCall) => unknown): { sb: SupabaseClient; calls: FakeCall[] } => {
  const calls: FakeCall[] = [];
  const sb = {
    from(table: string) {
      const c: FakeCall = { table, ops: [] };
      calls.push(c);
      const chain: Record<string | symbol, unknown> = new Proxy({}, {
        get(_t, prop) {
          if (prop === "then") return (okFn: (v: unknown) => void, ngFn: (e: unknown) => void) => { try { okFn(answer(c)); } catch (e) { ngFn(e); } };
          return (...args: unknown[]) => { c.ops.push([String(prop), args]); return chain; };
        },
      });
      return chain;
    },
  };
  return { sb: sb as unknown as SupabaseClient, calls };
};
const opOf = (c: FakeCall, m: string) => c.ops.find(([k]) => k === m)?.[1] ?? [];
const has = (c: FakeCall, m: string) => c.ops.some(([k]) => k === m);
const runCases = async () => {
  const realNow = Date.now();
  const last = new Date(realNow - D).toISOString();
  const weak: WeakRow[] = [{ key: "unknown:knowledge-gap", title: "題", area: "brain", status: "open", occurrences: 900, last_seen: last }];
  const open = [{ id: 1874, title: "弱い所の表: ブレインの読みと判断（brain・直近14日に出た 1件・出た回数 900）", parent_id: 1780, pillar_order: 101, stage: "todo", next_step: weakBundleNext(weaknessBundles(weak, realNow)[0], "12/31 07:03") }];
  const night = (daysAgo: number, byKey: Record<string, number> | null, fill: string | null = null) =>
    ({ id: `n${daysAgo}`, started_at: new Date(realNow - daysAgo * D).toISOString(), u_from: new Date(realNow - (daysAgo + 1) * D).toISOString(), u_to: new Date(realNow - daysAgo * D + 500).toISOString(), by_key: byKey, by_key_fill: fill });
  const nights = [night(1, { "unknown:knowledge-gap": 5 }), night(2, { "unknown:knowledge-gap": 3 }, "fill@1 2027-01-01T13:00:00.000Z"), night(3, null), night(20, { "unknown:knowledge-gap": 100 })];
  const answer = (cron: () => unknown) => (c: FakeCall) => {
    if (c.table === "brain_weaknesses") return { data: weak, error: null };
    if (c.table === "cron_run_logs") return cron();
    if (has(c, "update")) return { error: null };
    if (has(c, "like")) return { data: open, error: null };
    return { data: [], error: null };
  };

  // 読み: 窓と数の道だけ・夜の入口だけ・成功した回だけ・15日
  {
    const { sb, calls } = fake(answer(() => ({ data: nights, error: null })));
    const r = await loadWeakRecent(sb, realNow);
    const c = calls.find((x) => x.table === "cron_run_logs")!;
    eq(opOf(c, "select"), [NIGHT_LOG_SELECT], "窓と数の道だけ読む（result_json の全体を読まない）");
    ok(c.ops.some(([k, a]) => k === "eq" && a[0] === "cron_name" && a[1] === NIGHT_COUNTS_CRON) && c.ops.some(([k, a]) => k === "eq" && a[0] === "ok" && a[1] === true), "夜の入口の成功した回だけ");
    const gte = c.ops.find(([k]) => k === "gte")!;
    ok(gte[1][0] === "started_at" && Math.abs(Date.parse(String(gte[1][1])) - (realNow - 15 * D)) < 1000, "直近15日だけ読む");
    eq([r.recent?.nights, r.recent?.filled, r.recent?.missing, r.recent?.byKey], [3, 1, 1, { "unknown:knowledge-gap": 8 }], "14日の窓の分だけ足す（20日前は入れない）");
  }
  // 結び: 束の行と朝の1行に渡す
  {
    const { sb, calls } = fake(answer(() => ({ data: nights, error: null })));
    const run = await syncWeaknessBundles(sb, { env: {} });
    const up = calls.find((c) => has(c, "update"))!;
    const patch = opOf(up, "update")[0] as { next_step: string };
    ok(patch.next_step.includes("・unknown:knowledge-gap（900回・直近14日 8回・最後 "), patch.next_step.slice(0, 200));
    ok(patch.next_step.split("\n")[0].includes("夜の入口の記録 3晩（テストの会話を除く・埋め 1・欠け 1・窓 72時間）"), patch.next_step.split("\n")[0]);
    eq(run.recent?.top, [{ key: "unknown:knowledge-gap", n: 8, occ: 900 }], "朝の1行の上位");
    ok(weakBridgeLine(run).includes("直近の多い順: unknown:knowledge-gap 8回（通算 900回）"), weakBridgeLine(run));
    ok(calls.findIndex((c) => c.table === "cron_run_logs") < calls.findIndex((c) => has(c, "update")), "書く前に読む");
  }
  // 止めた時: 読まない・前と同じ字
  {
    const { sb, calls } = fake(answer(() => { throw new Error("読んではいけない"); }));
    const run = await syncWeaknessBundles(sb, { env: { WEAK_BRIDGE_RECENT_COUNTS: "off" } });
    ok(!calls.some((c) => c.table === "cron_run_logs"), "止めた時は夜の入口の記録を読まない");
    const patch = opOf(calls.find((c) => has(c, "update"))!, "update")[0] as { next_step: string };
    ok(!patch.next_step.includes("直近14日 ") && run.recentOff === true && weakBridgeLine(run).endsWith("・直近の夜の数は止めている（WEAK_BRIDGE_RECENT_COUNTS=off）"), "前と同じ字の束・朝の1行に止めた印");
  }
  // 読めない時: 束は前と同じ字で書く・訳を出す
  {
    const { sb, calls } = fake(answer(() => ({ data: null, error: { message: "timeout" } })));
    const run = await syncWeaknessBundles(sb, { env: {} });
    const patch = opOf(calls.find((c) => has(c, "update"))!, "update")[0] as { next_step: string };
    ok(!patch.next_step.includes("直近14日 ") && run.updated.length === 1, "読めなくても束は前と同じ字で書く");
    ok(run.recentError === "夜の入口の記録を読めなかった（timeout）" && weakBridgeLine(run).includes("・夜の入口の記録を読めなかった（timeout）"), "訳を朝の1行に");
    const { sb: sb2 } = fake(answer(() => { throw new Error("落ちた"); }));
    const run2 = await syncWeaknessBundles(sb2, { env: {} });
    ok(run2.recentError === "夜の入口の記録を読めなかった（落ちた）" && run2.updated.length === 1, "読みが落ちても結びは止めない");
  }
  // 下見: 数は出す・書かない
  {
    const { sb, calls } = fake(answer(() => ({ data: nights, error: null })));
    const run = await syncWeaknessBundles(sb, { dry: true, env: {} });
    ok(!calls.some((c) => has(c, "update") || has(c, "insert")) && run.recent?.nights === 3 && weakBridgeLine(run).endsWith("（試し・書いていない）"), "下見は書かずに数を出す");
  }
};

runCases()
  .then(() => console.log(`weakness-bridge-recent: ALL PASS（${n}）`))
  .catch((e) => { console.error(e); process.exit(1); });
