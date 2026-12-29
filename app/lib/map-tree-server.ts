// app/lib/map-tree-server.ts — 地図の木（quality_daily の route:map_tree の一番新しい日の1行）を読む（MAP_TREE_LINE か MAP_TREE_ROUTES_LINE〔#2003 逆算の道〕か MAP_TREE_ROUTES_FIT〔#2003 手5 道の当てはめ〕が on の時だけ）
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
// 2026-12-28 作業員W1（台帳 #2003・竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd・統括役 12/28 17時台「読む所（json と quality_daily の detail に
//   置いていた物から列へ）」「列が無い時（DDL の前）も落ちずに今まで通り動くこと」）: 会話で数えた申込（逆算の道の「申込まで N会話」）の正本は表 map_tree_nodes の列 by_conv。
//   木の1行の detail に印 byConvIn がある晩だけ、同じ組（その日・竹内さん本人・厚い節・作った時刻が同じ）の列を読んで節に付ける（mapTreeWithByConvRows）。
//   印が無い晩（列がまだ無い・表に書けなかった晩）は今まで通り detail の節の物＝表は読まない。列の読みは木の読みの残りの時間の内（足りない・読めない・合う組が無い時は
//   会話の数なしの木を返す＝逆算の道は番の数に戻る・木の1行は変わらない）。会話の数が読めなかった答えは 5分だけ置く（すぐ読み直す）。
import { MAP_TREE_METRIC, MAP_TREE_NODES_TABLE, mapTreeDayOf } from "./map-tree-key";
import { mapTreeLineOn, mapTreeOf, mapTreeWithByConvRows, type MapTreeRead, type MapTreeReadResult } from "./map-tree-read";
import { mapTreeRoutesLineOn } from "./map-tree-routes";
import { mapTreeRouteFitOn } from "./map-tree-route-fit";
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
/** 列 by_conv の読みに残す時間（木の読みの上限の内・これより残りが少なければ列を読まない） */
export const MAP_TREE_BY_CONV_MARGIN_MS = 150;
/** 列 by_conv を読む行の上限（厚い節の数・12/28 の写しで 46・超えた節は会話の数なし＝番の数に戻る） */
export const MAP_TREE_BY_CONV_ROWS_MAX = 500;

const procEnv = (): Env => (typeof process !== "undefined" ? process.env : {});
/** 試験の回（#1964 と同じ決まり＝試験の台本は必ずどちらかを付ける scripts/lib/llm-test-harness） */
export const mapTreeExamRun = (env: Env) => stationExpectExamRun(env);
/** 木を読む番（2026-12-28 #2003: 木の1行 MAP_TREE_LINE か、逆算の道 MAP_TREE_ROUTES_LINE のどちらかが on・どちらも off は DB を読まない）
 *  2026-12-29 #2003 手5: 道の当てはめ MAP_TREE_ROUTES_FIT だけ on でも読む（同じ木の読み・同じ置き時間） */
export const mapTreeUsed = (env: Env): boolean => mapTreeLineOn(env) || mapTreeRoutesLineOn(env) || mapTreeRouteFitOn(env);

type Slot = { at: number; p: Promise<MapTreeReadResult>; done: MapTreeReadResult | null };
const box: { slot: Slot | null } = { slot: null };
/** 置いた答えを捨てる（試験用） */
export function resetMapTreeCache(): void { box.slot = null; }

const timedOut = (): MapTreeReadResult => ({ tree: null, ms: MAP_TREE_TIMEOUT_MS, ok: false, timeout: true, cached: false });

type NodesRes = { data: unknown[] | null; error: { message: string } | null };
type NodesChain = PromiseLike<NodesRes> & { select(cols: string): NodesChain; eq(col: string, v: unknown): NodesChain; limit(n: number): NodesChain };
/** 上限の時間まで待つ（来なければ null・拒んだ時は呼ぶ側の catch） */
async function withinMs<T>(p: PromiseLike<T>, ms: number): Promise<T | null> {
  const timer: { h: ReturnType<typeof setTimeout> | null } = { h: null };
  try {
    return await Promise.race([Promise.resolve(p), new Promise<null>((res) => { timer.h = setTimeout(() => res(null), ms); })]);
  } finally {
    if (timer.h) clearTimeout(timer.h);
  }
}
/** 列 by_conv を同じ組から読んで節に付ける（印 byConvIn のある木だけ・leftMs＝残りの時間）。付かない時は訳（why）と元の木 */
async function byConvRead(sb: MapTreeClient, t: MapTreeRead, leftMs: number): Promise<{ tree: MapTreeRead; attached: number; why?: string }> {
  const day = mapTreeDayOf(t.builtAt);
  if (!day) return { tree: t, attached: 0, why: "作った時刻が読めない" };
  if (leftMs <= 0) return { tree: t, attached: 0, why: "時間が残っていない" };
  try {
    const q = (sb as unknown as { from(table: string): NodesChain }).from(MAP_TREE_NODES_TABLE)
      .select("key, built_at, by_conv").eq("day", day).eq("origin", "takeuchi").eq("thick", true).limit(MAP_TREE_BY_CONV_ROWS_MAX);
    const r = await withinMs(q, leftMs);
    if (!r) return { tree: t, attached: 0, why: "時間切れ" };
    if (r.error) return { tree: t, attached: 0, why: String(r.error.message).slice(0, 120) };
    const w = mapTreeWithByConvRows(t, r.data);
    return w.attached ? w : { ...w, why: `合う組が無い（${r.data?.length ?? 0}行）` };
  } catch (e) {
    return { tree: t, attached: 0, why: String(e).slice(0, 120) };
  }
}

/** DB を1回読む（上限の時間まで・拒まない） */
async function readOnce(d: MapTreeDeps, now: () => number): Promise<MapTreeReadResult> {
  const t0 = now();
  const read = async (): Promise<MapTreeReadResult> => {
    const sb = d.client ?? ((await import("./supabase-server")).supabase as unknown as MapTreeClient);
    const r = await sb.from("quality_daily").select("detail").eq("metric", MAP_TREE_METRIC).eq("scope", "all").order("day", { ascending: false }).limit(1);
    let tree: MapTreeRead | null = r.error || !r.data?.length ? null : mapTreeOf(r.data[0]?.detail, { nowMs: now(), mapFp: stationExpectMapFpNow() });
    // #2003: 会話で数えた申込が表の列にある晩だけ、残りの時間で列を読んで付ける（無い晩は表を読まない＝今まで通り）
    if (tree?.byConvIn) {
      const w = await byConvRead(sb, tree, (d.timeoutMs ?? MAP_TREE_TIMEOUT_MS) - (now() - t0) - MAP_TREE_BY_CONV_MARGIN_MS);
      if (w.why) console.warn(JSON.stringify({ tag: "map-tree:by-conv-missing", why: w.why }));
      tree = w.tree;
      return { tree, ms: Math.max(0, now() - t0), ok: true, timeout: false, cached: false, byConv: w.attached ? "table" : "none" };
    }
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
//   #2003: 会話の数を列から読めなかった木（byConv none）は 5分だけ置く（すぐ読み直す）
const fresh = (s: Slot | null, nowMs: number): s is Slot => !!s && (!s.done || nowMs - s.at < (s.done.ok && s.done.byConv !== "none" ? MAP_TREE_CACHE_OK_MS : MAP_TREE_CACHE_NG_MS));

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
