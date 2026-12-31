// app/lib/station-expect-server.ts — 駅の想定の表（quality_daily の route:station_expect の一番新しい日の1行）を読む（STATION_EXPECT_LINE が on の時だけ）
//
// 2026-12-28 作業員W1（台帳 #1964・統括役 12/28 10〜11時台の決め・私の要約）:
//   brain-core は今の呼び出し（applyRouteBrainTextIfEnabled の引数の物）に stationExpectNow() の値を入れるだけ（文も分かれ道も足さない・flow-budget は 0 のまま）。
//   読みは先に始める: 材料の先読み（material-prefetch-server.materialEarlyJobs・brain-core が毎番の材料の前に呼ぶ／入口の 8秒の待ちの間にも呼ばれる）が
//     stationExpectWarm() を呼ぶ。地図の文を作る所の stationExpectNow() は、始めた読みを待つだけ（待ちの上限は読みの始めから数える＝使う所で待つのは残りだけ）。
//   off: DB を読まない（warm は何もしない・now は null＝地図の文は1字も変わらない）。
//   試験の回（LLM_TEST_MODE か LLM_TEST_FINAL_CLAUDE=1・condition-map-brain.conditionMapExamRun と同じ決まり）: DB を読まず写し（station-expect-snapshot.ts・問題の会話を除いて作った表）。
//   読めない・古い・版や地図の駅が違う表・時間切れ: table は null（＝文は今のまま・判断は変えない）。どの時も ms と ok を返す
//     （地図の包みが根拠「駅の想定の読み:」にし、interest-leaf が digest の欄 sxt と、時間切れの材料の印 station_expect_timeout にする）。
//   置き: 使える表が読めた答えは 30分・読めなかった答えは 5分置く（読めない間に毎番 DB を読まない）。拒まない（例外は null の答え）。
//   時計の正本 app/lib/brain-clocks.ts の mat_station_expect（材料の層・race・1.5秒）。
import { MAIN_ROUTE, ROUTE_NODES } from "./apply-route-map";
import { STATION_EXPECT_METRIC, stationExpectLineOn, stationExpectMapFpOf, stationExpectTableOf, type StationExpectRead, type StationExpectTable } from "./station-expect";

type Env = Record<string, string | undefined>;
type Res = { data: Array<{ detail?: unknown }> | null; error: { message: string } | null };
type Chain = PromiseLike<Res> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, o: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
/** 読む口（本番は supabase-server・試験は作り物） */
export type StationExpectClient = { from(table: string): Chain };
export type StationExpectDeps = { env?: Env; client?: StationExpectClient; nowMs?: () => number; timeoutMs?: number; snapshot?: () => Promise<unknown> };

/** 待つ時間（ミリ秒・読みの始めから） */
export const STATION_EXPECT_TIMEOUT_MS = 1500;
/** 置く時間（使える表が読めた／読めなかった） */
export const STATION_EXPECT_CACHE_OK_MS = 30 * 60_000;
export const STATION_EXPECT_CACHE_NG_MS = 5 * 60_000;

const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});
/** 試験の回（condition-map-brain.conditionMapExamRun と同じ決まり・試験の台本は必ずどちらかを付ける scripts/lib/llm-test-harness） */
export const stationExpectExamRun = (env: Env) => !!String(env.LLM_TEST_MODE ?? "").trim() || String(env.LLM_TEST_FINAL_CLAUDE ?? "").trim() === "1";

const fp: { v: string | null } = { v: null };
/** 今の地図の駅の指紋（駅の id と名前・本線） */
export const stationExpectMapFpNow = (): string => (fp.v ??= stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE));

type Slot = { at: number; p: Promise<StationExpectRead>; done: StationExpectRead | null };
const box: { slot: Slot | null } = { slot: null };
/** 置いた答えを捨てる（試験用） */
export function resetStationExpectCache(): void { box.slot = null; }

const timedOut = (): StationExpectRead => ({ table: null, ms: STATION_EXPECT_TIMEOUT_MS, ok: false, timeout: true, cached: false });

/** DB を1回読む（上限の時間まで・拒まない） */
async function readOnce(d: StationExpectDeps, now: () => number): Promise<StationExpectRead> {
  const t0 = now();
  const read = async (): Promise<StationExpectRead> => {
    const sb = d.client ?? ((await import("./supabase-server")).supabase as unknown as StationExpectClient);
    const r = await sb.from("quality_daily").select("detail").eq("metric", STATION_EXPECT_METRIC).eq("scope", "all").order("day", { ascending: false }).limit(1);
    const table: StationExpectTable | null = r.error || !r.data?.length ? null : stationExpectTableOf(r.data[0]?.detail, { mapFp: stationExpectMapFpNow(), nowMs: now() });
    return { table, ms: Math.max(0, now() - t0), ok: !!table, timeout: false, cached: false };
  };
  const timer: { h: ReturnType<typeof setTimeout> | null } = { h: null };
  try {
    return await Promise.race([
      read(),
      new Promise<StationExpectRead>((res) => { timer.h = setTimeout(() => res(timedOut()), d.timeoutMs ?? STATION_EXPECT_TIMEOUT_MS); }),
    ]);
  } catch (e) {
    console.warn(JSON.stringify({ tag: "station-expect:read-failed", error: String(e).slice(0, 160) }));
    return { table: null, ms: Math.max(0, now() - t0), ok: false, timeout: false, cached: false };
  } finally {
    if (timer.h) clearTimeout(timer.h);
  }
}

/** 置いた答えがまだ使えるか（読み中も使える＝同じ読みを待つ） */
const fresh = (s: Slot | null, nowMs: number): s is Slot => !!s && (!s.done || nowMs - s.at < (s.done.ok ? STATION_EXPECT_CACHE_OK_MS : STATION_EXPECT_CACHE_NG_MS));

function startRead(d: StationExpectDeps, now: () => number): Slot {
  const slot: Slot = { at: now(), p: Promise.resolve(timedOut()), done: null };
  slot.p = readOnce(d, now).then((r) => { slot.done = r; return r; });
  box.slot = slot;
  return slot;
}

/** 先に読みを始める（off・試験の回・置いた答えがある時は何もしない・待たない・拒まない） */
export function stationExpectWarm(d: StationExpectDeps = {}): void {
  const env = d.env ?? procEnv();
  if (!stationExpectLineOn(env) || stationExpectExamRun(env)) return;
  const now = d.nowMs ?? Date.now;
  if (!fresh(box.slot, now())) startRead(d, now);
}

/** 地図の文を作る所で読む（off は null・試験の回は写し・それ以外は置いた答えか、始めた読みを待つ）。拒まない */
export async function stationExpectNow(d: StationExpectDeps = {}): Promise<StationExpectRead | null> {
  const env = d.env ?? procEnv();
  if (!stationExpectLineOn(env)) return null;
  const now = d.nowMs ?? Date.now;
  try {
    if (stationExpectExamRun(env)) {
      const snap = d.snapshot ? await d.snapshot() : (await import("./station-expect-snapshot")).STATION_EXPECT_SNAPSHOT;
      const table = stationExpectTableOf(snap, { mapFp: stationExpectMapFpNow(), nowMs: now(), maxAgeDays: null });
      return { table, ms: 0, ok: !!table, timeout: false, cached: true };
    }
    const s = box.slot;
    if (fresh(s, now())) {
      if (s.done) return { ...s.done, cached: true };
      return await s.p;
    }
    return await startRead(d, now).p;
  } catch (e) {
    console.warn(JSON.stringify({ tag: "station-expect:now-failed", error: String(e).slice(0, 160) }));
    return { table: null, ms: null, ok: false, timeout: false, cached: false };
  }
}
