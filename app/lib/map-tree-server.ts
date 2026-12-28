// app/lib/map-tree-server.ts — 地図の木（quality_daily の route:map_tree の一番新しい日の1行）を読む（MAP_TREE_LINE か MAP_TREE_ROUTES_LINE〔#2003 逆算の道〕が on の時だけ）
//
// 2026-12-28 作業員W1（台帳 #2004 ④・統括役 12/28 13時台の OK「map-tree-server（quality_daily の1行を読む・#1964 と同じ 1.5秒と置き時間）」）:
//   station-expect-server.ts（#1964）と同じ形。brain-core は今の呼び出し（applyRouteBrainTextIfEnabled の引数の物）に mapTreeNow() の値を入れるだけ
//   （文も分かれ道も足さない・flow-budget は 0 のまま・#1888 の形）。
//   読みは先に始める: 材料の先読み（material-prefetch-server.materialEarlyJobs）が mapTreeWarm() を呼ぶ。地図の文を作る所の mapTreeNow() は始めた読みを待つだけ
//     （待ちの上限は読みの始めから数える）。
//   off: DB を読まない（warm は何もしない・now は null＝地図の文は1字も変わらない）。
//   試験の回（LLM_TEST_MODE か LLM_TEST_FINAL_CLAUDE=1・station-expect-server.stationExpectExamRun と同じ決まり）: DB を読まず写し
//     （map-tree-snapshot.ts・問題集の会話を除いて作った木・時刻は見ない）。
//   読めない・古い（36時間）・版や地図の駅の指紋が違う木・時間切れ: tree は null（＝文は今のまま・判断は変えない）。どの時も ms と ok を返す
//     （地図の包みが根拠「木の節の読み:」にし、interest-leaf が digest の欄 mtt と、時間切れの材料の印 map_tree_timeout にする）。
//   置き: 使える木が読めた答えは 30分・読めなかった答えは 5分置く（読めない間に毎番 DB を読まない）。拒まない（例外は null の答え）。
//   時計の正本 app/lib/brain-clocks.ts の mat_map_tree（材料の層・race・1.5秒）。
import { MAP_TREE_METRIC } from "./map-tree-key";
import { mapTreeLineOn, mapTreeOf, type MapTreeRead, type MapTreeReadResult } from "./map-tree-read";
import { mapTreeRoutesLineOn } from "./map-tree-routes";
import { stationExpectExamRun, stationExpectMapFpNow } from "./station-expect-server";

type Env = Record<string, string | undefined>;
type Res = { data: Array<{ detail?: unknown }> | null; error: { message: string } | null };
type Chain = PromiseLike<Res> & {
  select(cols: string): Chain;
  eq(col: string, v: unknown): Chain;
  order(col: string, o: { ascending: boolean }): Chain;
  limit(n: number): Chain;
};
/** 読む口（本番は supabase-server・試験は作り物） */
export type MapTreeClient = { from(table: string): Chain };
export type MapTreeDeps = { env?: Env; client?: MapTreeClient; nowMs?: () => number; timeoutMs?: number; snapshot?: () => Promise<unknown> };

/** 待つ時間（ミリ秒・読みの始めから・#1964 と同じ） */
export const MAP_TREE_TIMEOUT_MS = 1500;
/** 置く時間（使える木が読めた／読めなかった・#1964 と同じ） */
export const MAP_TREE_CACHE_OK_MS = 30 * 60_000;
export const MAP_TREE_CACHE_NG_MS = 5 * 60_000;

const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});
/** 試験の回（#1964 と同じ決まり＝試験の台本は必ずどちらかを付ける scripts/lib/llm-test-harness） */
export const mapTreeExamRun = (env: Env) => stationExpectExamRun(env);
/** 木を読む番（2026-12-28 #2003: 木の1行 MAP_TREE_LINE か、逆算の道 MAP_TREE_ROUTES_LINE のどちらかが on・どちらも off は DB を読まない） */
export const mapTreeUsed = (env: Env): boolean => mapTreeLineOn(env) || mapTreeRoutesLineOn(env);

type Slot = { at: number; p: Promise<MapTreeReadResult>; done: MapTreeReadResult | null };
const box: { slot: Slot | null } = { slot: null };
/** 置いた答えを捨てる（試験用） */
export function resetMapTreeCache(): void { box.slot = null; }

const timedOut = (): MapTreeReadResult => ({ tree: null, ms: MAP_TREE_TIMEOUT_MS, ok: false, timeout: true, cached: false });

/** DB を1回読む（上限の時間まで・拒まない） */
async function readOnce(d: MapTreeDeps, now: () => number): Promise<MapTreeReadResult> {
  const t0 = now();
  const read = async (): Promise<MapTreeReadResult> => {
    const sb = d.client ?? ((await import("./supabase-server")).supabase as unknown as MapTreeClient);
    const r = await sb.from("quality_daily").select("detail").eq("metric", MAP_TREE_METRIC).eq("scope", "all").order("day", { ascending: false }).limit(1);
    const tree: MapTreeRead | null = r.error || !r.data?.length ? null : mapTreeOf(r.data[0]?.detail, { nowMs: now(), mapFp: stationExpectMapFpNow() });
    return { tree, ms: Math.max(0, now() - t0), ok: !!tree, timeout: false, cached: false };
  };
  const timer: { h: ReturnType<typeof setTimeout> | null } = { h: null };
  try {
    return await Promise.race([
      read(),
      new Promise<MapTreeReadResult>((res) => { timer.h = setTimeout(() => res(timedOut()), d.timeoutMs ?? MAP_TREE_TIMEOUT_MS); }),
    ]);
  } catch (e) {
    console.warn(JSON.stringify({ tag: "map-tree:read-failed", error: String(e).slice(0, 160) }));
    return { tree: null, ms: Math.max(0, now() - t0), ok: false, timeout: false, cached: false };
  } finally {
    if (timer.h) clearTimeout(timer.h);
  }
}

/** 置いた答えがまだ使えるか（読み中も使える＝同じ読みを待つ） */
const fresh = (s: Slot | null, nowMs: number): s is Slot => !!s && (!s.done || nowMs - s.at < (s.done.ok ? MAP_TREE_CACHE_OK_MS : MAP_TREE_CACHE_NG_MS));

function startRead(d: MapTreeDeps, now: () => number): Slot {
  const slot: Slot = { at: now(), p: Promise.resolve(timedOut()), done: null };
  slot.p = readOnce(d, now).then((r) => { slot.done = r; return r; });
  box.slot = slot;
  return slot;
}

/** 先に読みを始める（off・試験の回・置いた答えがある時は何もしない・待たない・拒まない） */
export function mapTreeWarm(d: MapTreeDeps = {}): void {
  const env = d.env ?? procEnv();
  if (!mapTreeUsed(env) || mapTreeExamRun(env)) return;
  const now = d.nowMs ?? Date.now;
  if (!fresh(box.slot, now())) startRead(d, now);
}

/** 地図の文を作る所で読む（off は null・試験の回は写し・それ以外は置いた答えか、始めた読みを待つ）。拒まない */
export async function mapTreeNow(d: MapTreeDeps = {}): Promise<MapTreeReadResult | null> {
  const env = d.env ?? procEnv();
  if (!mapTreeUsed(env)) return null;
  const now = d.nowMs ?? Date.now;
  try {
    if (mapTreeExamRun(env)) {
      const snap = d.snapshot ? await d.snapshot() : (await import("./map-tree-snapshot")).MAP_TREE_SNAPSHOT;
      const tree = mapTreeOf(snap, { nowMs: now(), maxAgeHours: null, mapFp: stationExpectMapFpNow() });
      return { tree, ms: 0, ok: !!tree, timeout: false, cached: true };
    }
    const s = box.slot;
    if (fresh(s, now())) {
      if (s.done) return { ...s.done, cached: true };
      return await s.p;
    }
    return await startRead(d, now).p;
  } catch (e) {
    console.warn(JSON.stringify({ tag: "map-tree:now-failed", error: String(e).slice(0, 160) }));
    return { tree: null, ms: null, ok: false, timeout: false, cached: false };
  }
}
