// npx tsx app/lib/__tests__/map-tree-server.test.ts
// 2026-12-28 作業員W1（台帳 #2004 ④・MAP_TREE_LINE 既定 off）: 地図の木の読み（DB は作り物の口だけ・本番の DB は読まない）
//   off は DB を読まない／試験の回は写しだけ（DB を読まない）／1.5秒の上限・拒まない／使える答えは 30分・読めない答えは 5分置く／
//   先に始めた読み（warm）を地図の文の所（now）が待つ＝読みは1回／写しの木は今の地図の駅で読める（地図を変えたら作り直す）・問題の会話を除いている・会話 id が無い
import assert from "node:assert/strict";
import { MAP_TREE_SNAPSHOT } from "../map-tree-snapshot";
import { MAP_TREE_BY_CONV_IN_TABLE, MAP_TREE_METRIC, MAP_TREE_NODES_TABLE, MAP_TREE_V } from "../map-tree-key";
import { mapTreeOf } from "../map-tree-read";
import { MAP_TREE_BY_CONV_ROWS_MAX, MAP_TREE_CACHE_NG_MS, MAP_TREE_CACHE_OK_MS, MAP_TREE_TIMEOUT_MS, mapTreeExamRun, mapTreeNow, mapTreeUsed, mapTreeWarm, resetMapTreeCache, type MapTreeClient } from "../map-tree-server";
import { STATION_EXPECT_CACHE_NG_MS, STATION_EXPECT_CACHE_OK_MS, STATION_EXPECT_TIMEOUT_MS, stationExpectMapFpNow } from "../station-expect-server";
import { BRAIN_CLOCKS } from "../brain-clocks";

type Res = { data: Array<{ detail?: unknown }> | null; error: { message: string } | null };
type ChainT = PromiseLike<Res> & { select(c: string): ChainT; eq(c: string, v: unknown): ChainT; order(c: string, o: { ascending: boolean }): ChainT; limit(n: number): ChainT };
/** 作り物の口: from の回数と、引いた列・条件を数える */
function mkClient(res: () => Promise<Res>): { calls: { from: number; args: string[] }; client: MapTreeClient } {
  const calls = { from: 0, args: [] as string[] };
  const chain: ChainT = {
    select(c: string): ChainT { calls.args.push(`select:${c}`); return chain; },
    eq(c: string, v: unknown): ChainT { calls.args.push(`eq:${c}=${String(v)}`); return chain; },
    order(c: string, o: { ascending: boolean }): ChainT { calls.args.push(`order:${c}:${o.ascending}`); return chain; },
    limit(n: number): ChainT { calls.args.push(`limit:${n}`); return chain; },
    then<A = Res, B = never>(a?: ((v: Res) => A | PromiseLike<A>) | null, b?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> { return res().then(a, b); },
  };
  const client: MapTreeClient = { from: (t: string) => { calls.from++; calls.args.push(`from:${t}`); return chain; } };
  return { calls, client };
}
const T0 = Date.parse("2026-12-28T13:00:00.000Z");
const node = (key: string, depth: 1 | 2 | 3 | 4, parent: string | null) => ({
  key, origin: "takeuchi", depth, station: "pickup", scene: depth >= 2 ? "cost" : null, ck: depth >= 3 ? "question" : null, act: depth === 4 ? "reply:answer" : null, parent,
  n: 10, convs: 5, advanced: 4, reached: 1, finished: 2, ap30: 1, ap30N: 8, next: { proposing: [6, 1, 4], "end:open": [4, 0, 3] }, nextReply: depth === 4 ? { thanks: 6 } : {}, goalAct: null, readKey: key,
});
const goodTree = (builtMs: number) => ({
  v: MAP_TREE_V, built_at: new Date(builtMs).toISOString(), thinN: 5, thinConvs: 3, mapVersion: null, mapFp: stationExpectMapFpNow(), names: { pickup: "物件ピックアップ" },
  record: { from: "2026-05-18", to: "2026-12-27", rows: 10, convs: 5 }, network: { best: [] },
  nodes: [node("pickup", 1, null), node("pickup:cost", 2, "pickup"), node("pickup:cost > question", 3, "pickup:cost"), node("pickup:cost > question > reply:answer", 4, "pickup:cost > question")],
});
const ON = { MAP_TREE_LINE: "on" };
/** 作り物の口（表ごとに別の答え）: 2026-12-28 #2003 の列 by_conv の読み */
type Res2 = { data: unknown[] | null; error: { message: string; code?: string } | null };
type Chain2 = PromiseLike<Res2> & { select(c: string): Chain2; eq(c: string, v: unknown): Chain2; order(c: string, o: { ascending: boolean }): Chain2; limit(n: number): Chain2 };
function mkClient2(res: Record<string, () => Promise<Res2>>): { calls: string[]; client: MapTreeClient } {
  const calls: string[] = [];
  const client = { from: (t: string): Chain2 => {
    calls.push(`from:${t}`);
    const chain: Chain2 = {
      select(c: string): Chain2 { calls.push(`select:${c}`); return chain; },
      eq(c: string, v: unknown): Chain2 { calls.push(`eq:${c}=${String(v)}`); return chain; },
      order(c: string, o: { ascending: boolean }): Chain2 { calls.push(`order:${c}:${o.ascending}`); return chain; },
      limit(n: number): Chain2 { calls.push(`limit:${n}`); return chain; },
      then<A = Res2, B = never>(a?: ((v: Res2) => A | PromiseLike<A>) | null, b?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> {
        const f: () => Promise<Res2> = res[t] ?? (async () => ({ data: null, error: { message: "no table" } }));
        return f().then(a, b);
      },
    };
    return chain;
  } } as unknown as MapTreeClient;
  return { calls, client };
}
/** 列に移した晩の木（節に byConv なし・印あり）と、同じ組の列の行 */
const movedTree = (builtMs: number) => ({ ...goodTree(builtMs), byConvIn: MAP_TREE_BY_CONV_IN_TABLE });
const colRows = (builtMs: number, at = new Date(builtMs).toISOString().replace(".000Z", "+00:00")) => goodTree(builtMs).nodes.map((x, i) => ({ key: x.key, built_at: at, by_conv: { reached: i + 1, next: { proposing: 1 } } }));

async function main() {
  // 試験の回の決まり（#1964 と同じ）・時間と置き時間も #1964 と同じ
  assert.equal(mapTreeExamRun({}), false);
  assert.equal(mapTreeExamRun({ LLM_TEST_MODE: "deepseek-all" }), true);
  assert.equal(mapTreeExamRun({ LLM_TEST_FINAL_CLAUDE: "1" }), true);
  assert.equal(mapTreeExamRun({ LLM_TEST_FINAL_CLAUDE: "0" }), false);
  assert.deepEqual([MAP_TREE_TIMEOUT_MS, MAP_TREE_CACHE_OK_MS, MAP_TREE_CACHE_NG_MS], [STATION_EXPECT_TIMEOUT_MS, STATION_EXPECT_CACHE_OK_MS, STATION_EXPECT_CACHE_NG_MS]);

  // off: DB を読まない（warm も now も）・now は null
  {
    resetMapTreeCache();
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTree(T0) }], error: null }));
    mapTreeWarm({ env: {}, client, nowMs: () => T0 });
    assert.equal(await mapTreeNow({ env: {}, client, nowMs: () => T0 }), null);
    assert.equal(calls.from, 0, "off は DB を読まない");
  }
  // 2026-12-28 #2003: 逆算の道（MAP_TREE_ROUTES_LINE）だけ on でも木を読む（同じ1行・同じ置き時間）。どちらも off は読まない
  {
    assert.deepEqual([mapTreeUsed({}), mapTreeUsed(ON), mapTreeUsed({ MAP_TREE_ROUTES_LINE: "on" }), mapTreeUsed({ MAP_TREE_LINE: "off", MAP_TREE_ROUTES_LINE: "off" })], [false, true, true, false]);
    // 2026-12-29 #2003 手5: 道の当てはめ（MAP_TREE_ROUTES_FIT）だけ on でも読む・3つとも off は読まない
    assert.deepEqual([mapTreeUsed({ MAP_TREE_ROUTES_FIT: "on" }), mapTreeUsed({ MAP_TREE_LINE: "off", MAP_TREE_ROUTES_LINE: "off", MAP_TREE_ROUTES_FIT: "off" })], [true, false]);
    resetMapTreeCache();
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTree(T0 - 3_600_000) }], error: null }));
    const RT = { MAP_TREE_ROUTES_LINE: "on" };
    mapTreeWarm({ env: RT, client, nowMs: () => T0 });
    const r = await mapTreeNow({ env: RT, client, nowMs: () => T0 });
    assert.ok(r && r.ok && r.tree && r.tree.nodes.size === 4, "逆算の道だけ on でも読める");
    assert.equal(calls.from, 1, "先に始めた読みを待つ（読みは1回）");
    resetMapTreeCache();
    const ex = await mapTreeNow({ env: { ...RT, LLM_TEST_MODE: "deepseek-all" }, client, nowMs: () => T0 });
    assert.ok(ex && ex.ok && ex.cached && calls.from === 1, "試験の回は写し（DB を読まない）");
  }
  // 試験の回: DB を読まず写し（時刻を見ない）・warm も何もしない
  {
    resetMapTreeCache();
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTree(T0) }], error: null }));
    const env = { ...ON, LLM_TEST_MODE: "deepseek-all" };
    mapTreeWarm({ env, client, nowMs: () => T0 });
    const r = await mapTreeNow({ env, client, nowMs: () => T0 + 400 * 86_400_000 });
    assert.ok(r && r.ok && r.tree && r.cached && r.ms === 0 && !r.timeout, JSON.stringify(r && { ok: r.ok, ms: r.ms }));
    assert.equal(calls.from, 0, "試験の回は DB を読まない");
    const bad = await mapTreeNow({ env, client, snapshot: async () => ({ v: "x" }) });
    assert.ok(bad && !bad.ok && bad.tree === null, "形の違う写しは null（文は今のまま）");
    const boom = await mapTreeNow({ env, client, snapshot: async () => { throw new Error("x"); } });
    assert.ok(boom && !boom.ok && boom.tree === null, "写しが読めなくても拒まない");
  }
  // 写しの木は今の地図の駅で読める（地図の駅の id・名前・本線を変えたら scripts/map-tree-build.ts --snapshot で作り直す）・問題の会話を除いた・会話 id が無い
  {
    const snap = mapTreeOf(MAP_TREE_SNAPSHOT, { nowMs: T0, maxAgeHours: null, mapFp: stationExpectMapFpNow() });
    assert.ok(snap, "写しが今の地図の指紋と合う（合わなければ作り直す）");
    assert.ok(snap!.nodes.size > 0, "厚い節がある");
    assert.ok(Number((MAP_TREE_SNAPSHOT as { excludedConvs?: unknown }).excludedConvs) > 0, "問題の会話を除いて作った写し");
    assert.ok(Object.keys(snap!.names).length > 0, "駅の名前が入っている");
    const text = JSON.stringify(MAP_TREE_SNAPSHOT);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text), "写しに会話の id を入れない");
  }
  // 本番の on: 読む列と条件・使える答えは 30分置く
  {
    resetMapTreeCache();
    let now = T0;
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTree(T0 - 3_600_000) }], error: null }));
    const r1 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r1 && r1.ok && r1.tree && !r1.cached && !r1.timeout, "読めた");
    assert.equal(r1!.tree!.nodes.size, 4);
    assert.deepEqual(calls.args, ["from:quality_daily", "select:detail", `eq:metric=${MAP_TREE_METRIC}`, "eq:scope=all", "order:day:false", "limit:1"], "1行だけ読む");
    now = T0 + MAP_TREE_CACHE_OK_MS - 60_000;
    const r2 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r2 && r2.ok && r2.cached && calls.from === 1, "30分の内は置いた答え（DB を読まない）");
    now = T0 + MAP_TREE_CACHE_OK_MS + 60_000;
    const r3 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r3 && r3.ok && !r3.cached && (calls.from as number) === 2, "30分を過ぎたら読み直す");
  }
  // 読めない答え（DB の誤り・行が無い・古い木・地図の駅が違う）: tree null・5分置く
  {
    resetMapTreeCache();
    let now = T0;
    const { calls, client } = mkClient(async () => ({ data: null, error: { message: "x" } }));
    const r1 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r1 && !r1.ok && r1.tree === null && !r1.timeout);
    now = T0 + MAP_TREE_CACHE_NG_MS - 60_000;
    const r2 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r2 && !r2.ok && r2.cached && calls.from === 1, "5分の内は読み直さない");
    now = T0 + MAP_TREE_CACHE_NG_MS + 60_000;
    await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.equal(calls.from, 2, "5分を過ぎたら読み直す");
    const cases: Array<[string, Res]> = [
      ["行が無い", { data: [], error: null }],
      ["36時間より古い木", { data: [{ detail: goodTree(T0 - 37 * 3_600_000) }], error: null }],
      ["地図の駅が違う木", { data: [{ detail: { ...goodTree(T0), mapFp: "fzzz" } }], error: null }],
    ];
    for (const [why, res] of cases) {
      resetMapTreeCache();
      const c = mkClient(async () => res);
      const r = await mapTreeNow({ env: ON, client: c.client, nowMs: () => T0 });
      assert.ok(r && !r.ok && r.tree === null, why);
    }
  }
  // 時間切れ: 上限で null・時間切れの印・拒まない（待つのは上限まで）
  {
    resetMapTreeCache();
    const { client } = mkClient(() => new Promise<Res>(() => undefined));
    const t0 = Date.now();
    const r = await mapTreeNow({ env: ON, client, timeoutMs: 30 });
    assert.ok(r && r.timeout && !r.ok && r.tree === null, "時間切れ");
    assert.ok(Date.now() - t0 < 1000, "上限で返る");
  }
  // 口が投げても拒まない
  {
    resetMapTreeCache();
    const client: MapTreeClient = { from: () => { throw new Error("boom"); } };
    const r = await mapTreeNow({ env: ON, client, nowMs: () => T0 });
    assert.ok(r && !r.ok && r.tree === null && !r.timeout, "投げても null の答え");
  }
  // 先に始めた読み（warm）を now が待つ＝DB は1回
  {
    resetMapTreeCache();
    let release: (v: Res) => void = () => undefined;
    const gate = new Promise<Res>((res) => { release = res; });
    const { calls, client } = mkClient(() => gate);
    mapTreeWarm({ env: ON, client, nowMs: () => T0 });
    assert.equal(calls.from, 1, "warm が読みを始める");
    mapTreeWarm({ env: ON, client, nowMs: () => T0 });
    assert.equal(calls.from, 1, "読み中に warm をもう一度呼んでも同じ読み");
    const p = mapTreeNow({ env: ON, client, nowMs: () => T0 });
    release({ data: [{ detail: goodTree(T0 - 60_000) }], error: null });
    const r = await p;
    assert.ok(r && r.ok && calls.from === 1, "now は始めた読みを待つ（読みは1回）");
  }
  // 2026-12-28 #2003: 会話で数えた申込が表の列にある晩（印 byConvIn）だけ、同じ組（その日・本人・厚い節）の列を読んで節に付ける。印が無い晩は表を読まない（上の「1行だけ読む」）
  {
    resetMapTreeCache();
    let now = T0;
    const built = T0 - 3_600_000;
    const { calls, client } = mkClient2({
      quality_daily: async () => ({ data: [{ detail: movedTree(built) }], error: null }),
      [MAP_TREE_NODES_TABLE]: async () => ({ data: colRows(built), error: null }),
    });
    const r = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r && r.ok && r.tree && r.byConv === "table", "列から付けた");
    assert.deepEqual([...r!.tree!.nodes.values()].map((x) => x.byConv?.reached), [1, 2, 3, 4], "同じ鍵の節に付く");
    const day = new Date(built + 9 * 3_600_000).toISOString().slice(0, 10);
    assert.deepEqual(calls.slice(6), [`from:${MAP_TREE_NODES_TABLE}`, "select:key, built_at, by_conv", `eq:day=${day}`, "eq:origin=takeuchi", "eq:thick=true", `limit:${MAP_TREE_BY_CONV_ROWS_MAX}`], "同じ組の要る列だけ・厚い節だけ");
    assert.ok(MAP_TREE_BY_CONV_ROWS_MAX < 1000, "1回で読める行の内（頁なしで読む）");
    now = T0 + MAP_TREE_CACHE_OK_MS - 60_000;
    const r2 = await mapTreeNow({ env: ON, client, nowMs: () => now });
    assert.ok(r2 && r2.cached && r2.byConv === "table" && calls.filter((c) => c.startsWith("from:")).length === 2, "30分は置いた答え（表も読まない）");
  }
  // 列が読めない（列がまだ無い・誤り）・別の組しか無い・時間が足りない: 木は返す（会話の数なし＝番の数に戻る）・5分だけ置く
  {
    const built = T0 - 3_600_000;
    for (const [why, nodesRes] of [
      ["列が無い", async () => ({ data: null, error: { message: "column map_tree_nodes.by_conv does not exist", code: "42703" } })],
      ["別の組", async () => ({ data: colRows(built, "2026-12-27T13:00:00+00:00"), error: null })],
      ["行が無い", async () => ({ data: [], error: null })],
      ["投げる", async () => { throw new Error("boom"); }],
    ] as const) {
      resetMapTreeCache();
      let now = T0;
      const { calls, client } = mkClient2({ quality_daily: async () => ({ data: [{ detail: movedTree(built) }], error: null }), [MAP_TREE_NODES_TABLE]: nodesRes });
      const r = await mapTreeNow({ env: ON, client, nowMs: () => now });
      assert.ok(r && r.ok && r.tree && r.tree.nodes.size === 4 && r.byConv === "none", `${why}: 木は返す`);
      assert.ok([...r!.tree!.nodes.values()].every((x) => x.byConv === undefined), `${why}: 会話の数なし`);
      now = T0 + MAP_TREE_CACHE_NG_MS - 1000;
      await mapTreeNow({ env: ON, client, nowMs: () => now });
      assert.equal(calls.filter((c) => c === "from:quality_daily").length, 1, `${why}: 5分の内は置いた答え`);
      now = T0 + MAP_TREE_CACHE_NG_MS + 1000;
      await mapTreeNow({ env: ON, client, nowMs: () => now });
      assert.equal(calls.filter((c) => c === "from:quality_daily").length, 2, `${why}: 5分を過ぎたら読み直す`);
    }
    // 列の読みが遅い: 木の読みの上限の内で切って木を返す（木ごと時間切れにしない）
    resetMapTreeCache();
    const { client } = mkClient2({
      quality_daily: async () => ({ data: [{ detail: movedTree(built) }], error: null }),
      [MAP_TREE_NODES_TABLE]: () => new Promise<Res2>(() => undefined),
    });
    const t0 = Date.now();
    const r = await mapTreeNow({ env: ON, client, nowMs: () => T0, timeoutMs: 400 });
    assert.ok(r && r.ok && r.tree && !r.timeout && r.byConv === "none", "列が遅くても木は返す");
    assert.ok(Date.now() - t0 < 1000, "上限の内で切る");
  }
  // 時計の正本に読みの時計が1行・上限の秒が同じ
  {
    const c = BRAIN_CLOCKS.find((x) => x.id === "mat_map_tree");
    assert.ok(c && c.ms === MAP_TREE_TIMEOUT_MS && c.file === "app/lib/map-tree-server.ts" && c.layer === "material", "brain-clocks の mat_map_tree");
  }
  resetMapTreeCache();
  console.log("map-tree-server: ok");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
