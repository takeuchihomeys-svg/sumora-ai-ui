// npx tsx app/lib/__tests__/station-expect-server.test.ts
// 2026-12-28 作業員W1（台帳 #1964・STATION_EXPECT_LINE 既定 off）: 駅の想定の表の読み（DB は作り物の口だけ・本番の DB は読まない）
//   off は DB を読まない／試験の回は写しだけ（DB を読まない）／1.5秒の上限・拒まない／使える答えは 30分・読めない答えは 5分置く／
//   先に始めた読み（warm）を地図の文の所（now）が待つ＝読みは1回／写しの表は今の地図の駅で読める（地図を変えたら作り直す）
import assert from "node:assert/strict";
import { STATION_EXPECT_SNAPSHOT } from "../station-expect-snapshot";
import { STATION_EXPECT_METRIC, STATION_EXPECT_V, stationExpectNextOpenOf, stationExpectTableOf, type StationExpectTable } from "../station-expect";
import {
  STATION_EXPECT_CACHE_NG_MS, STATION_EXPECT_CACHE_OK_MS, STATION_EXPECT_TIMEOUT_MS, resetStationExpectCache, stationExpectExamRun, stationExpectMapFpNow,
  stationExpectNow, stationExpectWarm, type StationExpectClient,
} from "../station-expect-server";
import { BRAIN_CLOCKS } from "../brain-clocks";

type Res = { data: Array<{ detail?: unknown }> | null; error: { message: string } | null };
type ChainT = PromiseLike<Res> & { select(c: string): ChainT; eq(c: string, v: unknown): ChainT; order(c: string, o: { ascending: boolean }): ChainT; limit(n: number): ChainT };
/** 作り物の口: from の回数と、引いた列・条件を数える */
function mkClient(res: () => Promise<Res>): { calls: { from: number; args: string[] }; client: StationExpectClient } {
  const calls = { from: 0, args: [] as string[] };
  const chain: ChainT = {
    select(c: string): ChainT { calls.args.push(`select:${c}`); return chain; },
    eq(c: string, v: unknown): ChainT { calls.args.push(`eq:${c}=${String(v)}`); return chain; },
    order(c: string, o: { ascending: boolean }): ChainT { calls.args.push(`order:${c}:${o.ascending}`); return chain; },
    limit(n: number): ChainT { calls.args.push(`limit:${n}`); return chain; },
    then<A = Res, B = never>(a?: ((v: Res) => A | PromiseLike<A>) | null, b?: ((e: unknown) => B | PromiseLike<B>) | null): PromiseLike<A | B> { return res().then(a, b); },
  };
  const client: StationExpectClient = { from: (t: string) => { calls.from++; calls.args.push(`from:${t}`); return chain; } };
  return { calls, client };
}
const T0 = Date.parse("2026-12-28T13:00:00.000Z");
const goodTable = (builtMs: number): StationExpectTable => ({
  v: STATION_EXPECT_V, builtAt: new Date(builtMs).toISOString(), mapFp: stationExpectMapFpNow(), mapV: null,
  record: { from: "2026-05-18", to: "2026-12-27", at: new Date(builtMs).toISOString(), turns: 10, convs: 2 },
  level1: "駅", level1From: "試験", thinN: 5, names: {}, acts: {},
  rows: { pickup: { n: 10, c: 2, nx: [["proposing", 6]], nxN: 6, ap: [2, 10], vw: [1, 10], dA: null, mA: null, mv: [], src: "takeuchi" } }, cells: {},
});
const ON = { STATION_EXPECT_LINE: "on" };

async function main() {
  // 試験の回の決まり（condition-map-brain.conditionMapExamRun と同じ）
  assert.equal(stationExpectExamRun({}), false);
  assert.equal(stationExpectExamRun({ LLM_TEST_MODE: "deepseek-all" }), true);
  assert.equal(stationExpectExamRun({ LLM_TEST_FINAL_CLAUDE: "1" }), true);
  assert.equal(stationExpectExamRun({ LLM_TEST_FINAL_CLAUDE: "0" }), false);

  // off: DB を読まない（warm も now も）・now は null
  {
    resetStationExpectCache();
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTable(T0) }], error: null }));
    stationExpectWarm({ env: {}, client, nowMs: () => T0 });
    assert.equal(await stationExpectNow({ env: {}, client, nowMs: () => T0 }), null);
    assert.equal(calls.from, 0, "off は DB を読まない");
  }
  // 試験の回: DB を読まず写し（時刻を見ない）・warm も何もしない
  {
    resetStationExpectCache();
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTable(T0) }], error: null }));
    const env = { ...ON, LLM_TEST_MODE: "deepseek-all" };
    stationExpectWarm({ env, client, nowMs: () => T0 });
    const r = await stationExpectNow({ env, client, nowMs: () => T0 + 400 * 86_400_000 });
    assert.ok(r && r.ok && r.table && r.cached && r.ms === 0 && !r.timeout, JSON.stringify(r && { ok: r.ok, ms: r.ms }));
    assert.equal(calls.from, 0, "試験の回は DB を読まない");
    const bad = await stationExpectNow({ env, client, snapshot: async () => ({ v: "x" }) });
    assert.ok(bad && !bad.ok && bad.table === null, "形の違う写しは null（文は今のまま）");
    const boom = await stationExpectNow({ env, client, snapshot: async () => { throw new Error("x"); } });
    assert.ok(boom && !boom.ok && boom.table === null, "写しが読めなくても拒まない");
  }
  // 写しの表は今の地図の駅で読める（地図の駅の id・名前・本線を変えたら scripts/station-expect-build.ts --snapshot で作り直す）
  {
    const snap = stationExpectTableOf(STATION_EXPECT_SNAPSHOT, { mapFp: stationExpectMapFpNow(), nowMs: T0, maxAgeDays: null });
    assert.ok(snap, "写しが今の地図の指紋と合う（合わなければ作り直す）");
    assert.ok(Object.keys(snap!.rows).length > 0 && (snap!.excludedConvs ?? 0) > 0, "問題の会話を除いて作った写し");
    const text = JSON.stringify(STATION_EXPECT_SNAPSHOT);
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(text), "写しに会話の id を入れない");
    // 2026-12-29 #1964（fb3df722 ②）: 写しは朝の数で測った段と素朴な基準の門の数を持つ（無いと試験の on で次の駅の割合が出ない＝作り直す）
    assert.ok(snap!.gate1 && snap!.gate1.level === snap!.level1, "写しに素朴な基準の門の数（1手先の段と同じ段）");
    assert.ok(!snap!.level1From.startsWith("既定"), "写しの段は朝の数で決めた物（既定＝測っていない段で作らない）");
    assert.equal(typeof stationExpectNextOpenOf(snap!), "boolean");
  }
  // 本番の on: 読む列と条件・使える答えは 30分置く
  {
    resetStationExpectCache();
    let now = T0;
    const { calls, client } = mkClient(async () => ({ data: [{ detail: goodTable(T0 - 3_600_000) }], error: null }));
    const r1 = await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.ok(r1 && r1.ok && r1.table && !r1.cached && !r1.timeout, "読めた");
    assert.deepEqual(calls.args, ["from:quality_daily", "select:detail", `eq:metric=${STATION_EXPECT_METRIC}`, "eq:scope=all", "order:day:false", "limit:1"], "1行だけ読む");
    now = T0 + STATION_EXPECT_CACHE_OK_MS - 60_000;
    const r2 = await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.ok(r2 && r2.ok && r2.cached && calls.from === 1, "30分の内は置いた答え（DB を読まない）");
    now = T0 + STATION_EXPECT_CACHE_OK_MS + 60_000;
    const r3 = await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.ok(r3 && r3.ok && !r3.cached && (calls.from as number) === 2, "30分を過ぎたら読み直す");
  }
  // 読めない答え（DB の誤り・行が無い・古い表・地図の駅が違う）: table null・5分置く
  {
    resetStationExpectCache();
    let now = T0;
    const { calls, client } = mkClient(async () => ({ data: null, error: { message: "x" } }));
    const r1 = await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.ok(r1 && !r1.ok && r1.table === null && !r1.timeout);
    now = T0 + STATION_EXPECT_CACHE_NG_MS - 60_000;
    const r2 = await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.ok(r2 && !r2.ok && r2.cached && calls.from === 1, "5分の内は読み直さない");
    now = T0 + STATION_EXPECT_CACHE_NG_MS + 60_000;
    await stationExpectNow({ env: ON, client, nowMs: () => now });
    assert.equal(calls.from, 2, "5分を過ぎたら読み直す");
    const cases: Array<[string, Res]> = [
      ["行が無い", { data: [], error: null }],
      ["2日より古い表", { data: [{ detail: goodTable(T0 - 3 * 86_400_000) }], error: null }],
      ["地図の駅が違う表", { data: [{ detail: { ...goodTable(T0), mapFp: "fzzz" } }], error: null }],
    ];
    for (const [why, res] of cases) {
      resetStationExpectCache();
      const c = mkClient(async () => res);
      const r = await stationExpectNow({ env: ON, client: c.client, nowMs: () => T0 });
      assert.ok(r && !r.ok && r.table === null, why);
    }
  }
  // 時間切れ: 上限で null・時間切れの印・拒まない（待つのは上限まで）
  {
    resetStationExpectCache();
    const { client } = mkClient(() => new Promise<Res>(() => undefined));
    const t0 = Date.now();
    const r = await stationExpectNow({ env: ON, client, timeoutMs: 30 });
    assert.ok(r && r.timeout && !r.ok && r.table === null, "時間切れ");
    assert.ok(Date.now() - t0 < 1000, "上限で返る");
    assert.equal(STATION_EXPECT_TIMEOUT_MS, 1500);
  }
  // 口が投げても拒まない
  {
    resetStationExpectCache();
    const client: StationExpectClient = { from: () => { throw new Error("boom"); } };
    const r = await stationExpectNow({ env: ON, client, nowMs: () => T0 });
    assert.ok(r && !r.ok && r.table === null && !r.timeout, "投げても null の答え");
  }
  // 先に始めた読み（warm）を now が待つ＝DB は1回
  {
    resetStationExpectCache();
    // 答えの約束は先に作る（await の then は次の小さな仕事で呼ばれる＝作る前に release を呼ぶと届かない）
    let release: (v: Res) => void = () => undefined;
    const gate = new Promise<Res>((res) => { release = res; });
    const { calls, client } = mkClient(() => gate);
    stationExpectWarm({ env: ON, client, nowMs: () => T0 });
    assert.equal(calls.from, 1, "warm が読みを始める");
    stationExpectWarm({ env: ON, client, nowMs: () => T0 });
    assert.equal(calls.from, 1, "読み中に warm をもう一度呼んでも同じ読み");
    const p = stationExpectNow({ env: ON, client, nowMs: () => T0 });
    release({ data: [{ detail: goodTable(T0 - 60_000) }], error: null });
    const r = await p;
    assert.ok(r && r.ok && calls.from === 1, "now は始めた読みを待つ（読みは1回）");
  }
  // 時計の正本に読みの時計が1行・上限の秒が同じ
  {
    const c = BRAIN_CLOCKS.find((x) => x.id === "mat_station_expect");
    assert.ok(c && c.ms === STATION_EXPECT_TIMEOUT_MS && c.file === "app/lib/station-expect-server.ts" && c.layer === "material", "brain-clocks の mat_station_expect");
  }
  resetStationExpectCache();
  console.log("station-expect-server: ok");
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
