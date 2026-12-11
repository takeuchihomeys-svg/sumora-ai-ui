// app/lib/desired-area-stations-server.ts — desired_area を書く口から呼ぶ（駅の表 station_map を読んで、純関数 storeDesiredAreaStations に渡す・2026-12-08 作業員D）
//   駅の表は10分だけ手元に置く（書く口ごとに読まない）。読めない時は書き換えない（拡張に推測の名前を渡さない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeDesiredAreaStations, desiredAreaStationsOn, areaStoreLog, type AreaStoreResult } from "./desired-area-stations";
import { buildStationTokenIndex, type StationMapRow, type StationTokenIndex } from "./station-token-index";
import { currentSwitchStage, loadSwitchStageCtx, runWithSwitchStage, type SwitchStageCtx } from "./switch-stage";
import { applyFloorPlanColumn, floorPlanColumnOn, floorPlanStoreLog } from "./floor-plan-column";
import { applyCommuteMode } from "./commute-mode-brain";

const TTL_MS = 10 * 60_000;
let cache: { at: number; idx: StationTokenIndex } | null = null;

export async function loadStationTokenIndex(db: SupabaseClient): Promise<StationTokenIndex | null> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.idx;
  try {
    const rows: StationMapRow[] = [];
    for (let p = 0; p < 5; p++) {
      const { data, error } = await db.from("station_map").select("token, confidence, source, realpro_lines").range(p * 1000, p * 1000 + 999);
      if (error) { console.warn("[desired-area-stations] station_map:", error.message); return cache?.idx ?? null; }
      rows.push(...((data ?? []) as StationMapRow[]));
      if ((data ?? []).length < 1000) break;
    }
    const idx = buildStationTokenIndex(rows);
    if (!idx.size) return null;
    // 沿線区間（「御堂筋線（中津〜本町）」）を駅に直すための路線の並び（line_stations・読めない時は区間を読まないだけ）
    try {
      const ls: Array<{ line_name: string; station_name: string; order_idx: number }> = [];
      for (let p = 0; p < 5; p++) {
        const { data, error } = await db.from("line_stations").select("line_name, station_name, order_idx").range(p * 1000, p * 1000 + 999);
        if (error) break;
        ls.push(...((data ?? []) as typeof ls));
        if ((data ?? []).length < 1000) break;
      }
      const order: Record<string, string[]> = {};
      for (const r of [...ls].sort((a, b) => a.order_idx - b.order_idx)) (order[r.line_name] ??= []).push(r.station_name);
      if (Object.keys(order).length) idx.lineOrder = order;
    } catch { /* 区間は読まない */ }
    cache = { at: Date.now(), idx };
    return idx;
  } catch (e) {
    console.warn("[desired-area-stations] station_map:", e instanceof Error ? e.message : e);
    return cache?.idx ?? null;
  }
}

/**
 * 2026-12-08 夕 作業員D（統括役の頼み・C の点検「入れ物の外で読むと表の段が効かない」）: 書く口の多くは会話の入れ物（ALS）の外
 *   （line-webhook の p4・format、bg-async の brain_bridge、画面の保存、同期・補充）。外で stagedOnGlobal を読むと
 *   会話 id も rollout_overrides も無い＝env の =on だけになり、yuma・pct はもちろん all も届かない。
 *   ここで入れ物を作ってから段（DESIRED_AREA_STATIONS_STORE・AREA_TOWN_STATIONS・STATION_AROUND_ADJ）を読む。
 *   会話 id: 今の入れ物の物 → opts.conversationId → お客様の id（opts.customerId・current.id・updates.id）に紐付いた会話を1つ。
 *   会話が分からない時も表は読む（all は届く・yuma/pct は会話の要る段なので届かない）。
 */
export type AreaStageOpts = { conversationId?: string | null; customerId?: string | null };
const idOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);

/** 段を読む入れ物（今の入れ物に会話 id があれば null＝今の入れ物のまま読む） */
export async function areaStageCtx(db: SupabaseClient, opts: AreaStageOpts = {}, ...rows: Array<Record<string, unknown> | null | undefined>): Promise<SwitchStageCtx | null> {
  if (currentSwitchStage()?.conversationId) return null;
  let cid = idOf(opts.conversationId);
  const pcId = idOf(opts.customerId) ?? rows.map((r) => idOf(r?.id)).find((x) => !!x) ?? null;
  if (!cid && pcId) {
    try {
      const { data } = await db.from("conversations").select("id").eq("property_customer_id", pcId).order("created_at", { ascending: false }).limit(1);
      cid = idOf(((data ?? []) as Array<{ id?: unknown }>)[0]?.id);
    } catch { /* 会話なし＝表の段だけ */ }
  }
  try { return await loadSwitchStageCtx(cid); } catch { return null; }
}
const inCtx = <R,>(ctx: SwitchStageCtx | null, fn: () => R): R => (ctx ? runWithSwitchStage(ctx, fn) : fn());

/** 入れ物の中で DESIRED_AREA_STATIONS_STORE を読む（書く前に other_requests を読むか決める口・画面の保存と条件ブレイン） */
/** 2026-12-11 作業員D: 間取りの欄を記号にそろえる口（エリアを書かない書き口用・条件ブレイン・画面の保存）。updates をその場で書き換える */
export async function storeFloorPlanColumnFor(db: SupabaseClient, writer: string, updates: Record<string, unknown>, current?: { other_requests?: unknown } | null, opts: AreaStageOpts & { ctx?: SwitchStageCtx | null } = {}): Promise<boolean> {
  if (!updates || typeof updates.floor_plan !== "string" || !updates.floor_plan.trim()) return false;
  try {
    const ctx = opts.ctx !== undefined ? opts.ctx : await areaStageCtx(db, opts, current as Record<string, unknown> | null, updates);
    const on = inCtx(ctx, () => floorPlanColumnOn());
    // 今の other_requests を引き継ぐ（渡されていない時は1行だけ読む・on で文を回す時だけ）
    let cur = current ?? null;
    const pcId = opts.customerId ?? null;
    if (on && !cur && !("other_requests" in updates) && pcId) {
      const { data } = await db.from("property_customers").select("other_requests").eq("id", pcId).maybeSingle();
      cur = (data ?? null) as { other_requests?: unknown } | null;
    }
    const fr = applyFloorPlanColumn(updates, cur, on);
    if (fr.kind && fr.kind !== "clean" && fr.kind !== "empty") console.log(floorPlanStoreLog(writer, fr, on));
    return fr.changed;
  } catch { return false; }
}

export async function desiredAreaStationsOnFor(db: SupabaseClient, opts: AreaStageOpts = {}): Promise<{ on: boolean; ctx: SwitchStageCtx | null }> {
  const ctx = await areaStageCtx(db, opts);
  return { on: inCtx(ctx, () => desiredAreaStationsOn()), ctx };
}

/** 書く直前に当てる（スイッチ off・desired_area が無い時は表を読まない）。直したらログを1行 */
export async function storeDesiredAreaStationsFor<T extends Record<string, unknown>>(db: SupabaseClient, writer: string, updates: T, current?: { other_requests?: unknown } | null, opts: AreaStageOpts & { ctx?: SwitchStageCtx | null } = {}): Promise<AreaStoreResult<T>> {
  const same: AreaStoreResult<T> = { updates, changed: false, from: null, to: null, unread: [], kind: null };
  // 2026-12-11 作業員D（統括役・条件の読みの続き「③間取りの欄に文」・FLOOR_PLAN_COLUMN_SYMBOLS 既定 off）: 間取りの欄を記号にそろえる（floor-plan-column.ts）。
  //   書く口（format・format_casual・p4・brain_bridge・補充・同期・2人目の条件）は皆ここを通るので、エリアより先にここで当てる。
  //   updates をその場で書き換える（呼ぶ側は changed の時だけ Object.assign するが、エリアの答え〔changed・to・kind〕は今まで通りエリアだけを指す）
  let ctxMemo: SwitchStageCtx | null | undefined = opts.ctx;
  const ctxOf = async () => (ctxMemo !== undefined ? ctxMemo : (ctxMemo = await areaStageCtx(db, opts, current as Record<string, unknown> | null, updates)));
  if (updates && typeof updates.floor_plan === "string" && updates.floor_plan.trim()) {
    try {
      const fctx = await ctxOf();
      const on = inCtx(fctx, () => floorPlanColumnOn());
      const fr = applyFloorPlanColumn(updates, current ?? null, on);
      if (fr.kind && fr.kind !== "clean" && fr.kind !== "empty") console.log(floorPlanStoreLog(writer, fr, on));
    } catch { /* 間取りの直しの失敗で書き込みを止めない */ }
  }
  // 2026-12-11 作業員C（竹内さん Q1・承認の DDL commute_mode・AREA_MODE_DIST 既定 off）: エリアの文から通勤の手段を読めた時だけ commute_mode を書く。
  //   書く口（format・format_casual・p4・brain_bridge・PATCH・condition_brain）は皆ここを通る。電車の欄を出口が消した時（自転車・徒歩）も手段は残す
  if (updates && typeof updates.desired_area === "string" && updates.desired_area.trim()) {
    try {
      const cctx = await ctxOf();
      const md = inCtx(cctx, () => applyCommuteMode(updates as Record<string, unknown>));
      if (md) console.log(`[commute-mode] writer=${writer} mode=${md}`);
    } catch { /* 手段の読みの失敗で書き込みを止めない */ }
  }
  if (!updates || typeof updates.desired_area !== "string" || !updates.desired_area.trim()) return same;
  const ctx = await ctxOf();
  if (!inCtx(ctx, () => desiredAreaStationsOn())) return same;
  const idx = await loadStationTokenIndex(db);
  const r = inCtx(ctx, () => storeDesiredAreaStations(updates, current ?? null, idx));
  if (r.changed) console.log(areaStoreLog(writer, r as AreaStoreResult<Record<string, unknown>>));
  return r;
}
