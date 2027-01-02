// scripts/lib/metric-map-server.ts — 数ごとの地図（木）を作って書く・見込みを実測と突き合わせる（読む・書く・LLM なし・作業員P・2026-11-23・台帳 #610）
//   純な計算は app/lib/metric-map.ts。ここは DB の読み書きだけ。
//   重い読み（60日の AIX の番の木）は夜（JST 22〜9時）だけ・1日1回（今日の行があれば作らない）。昼は前に作った木を読むだけ（営業時間は全件読みしない）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { checkConductor } from "../check-conductor";
import { feelingAppealTurnsOf, type FeelingAppealRow } from "../../app/lib/feeling-appeal-map";
import { pickupUnderstandTurnsOf, type PickupUnderstandRow } from "../../app/lib/pickup-understand-map";
// 2027-01-01 統括役（台帳 #2190 ①）: 返信の一致（reply_match_28d）の木の番（純関数）
import { replyMatchTurnsOf, type ReplyMatchTreeRow } from "../../app/lib/reply-match-map";
import { readFileSync as readFileSyncMM, existsSync as existsSyncMM } from "node:fs";
import { join as joinMM } from "node:path";
import { tmpdir as tmpdirMM } from "node:os";
import { runTsx as runTsxMM } from "./self-improve-growth";
import { weakStationHolesOf } from "./hole-reach-weekly";
import { HOLE_TITLE_HEAD, type HoleTree } from "./weak-leaf-ledger";
import {
  MAP_ROOTS, rootOf, covers, buildTree, sumMismatches, rankLeaves, leavesOf, forecastVerdictOf, dueChecksOf, gapCauseHintOf, sceneOfWatchKey, relatedFoundationOf, ownerOfLeaf,
  itemsForRoot, rebaseKey, deviceTurnsOf, routeTurnsOf, holesOf, HOLE_MISSES, decidedTurnIdsOf, decidedRouteIdxOf, routeProgressTurnsOf, closingTurnsOf, promiseMapTurnsOf, jsonTurnsOf, conductorReachOf, type LinkageStatus, sideOf, deviceMoveRowOf, type SideMark, leafJa, missBreakdownOf, BROUGHT_SHAPE_RE, fixedSinceOf, ackPlusCheckPromiseOf, type DeviceTurnRow, type RouteTurnRow,
  MAP_CAUSE_JA, COUNT_VERSION, countVersionLine, countVersionOf, type MapNode, type MapRootDef, type MapTurn, type ForecastItem, type RankedLeaf, type WriterSelect, type MapCause, type ForecastVerdict,
  mapHoleSplitOf, idleHoleLineOf, IDLE_TODO_DAYS,
} from "../../app/lib/metric-map";
// 2026-12-24 作業員W1（台帳 #1591・統括役の決め 3・C 確かめ）: 見込みの物差しを見張りの番に・細い見込みを pending から外す（純な計算は forecast-watch-turns）
import { WATCH_FORECAST_METRIC, watchWindowVerdict, watchRateOf, thinSweepOf, thinNoteOf, isThinForecast, forecastWatchTurnsOn, type WatchTurnLite } from "./forecast-watch-turns";
// 2026-12-25 作業員W2（#1682・統括役の決め1）: 申込までの地図の番の数え方の切り替え（on の日から数え方の版 v7）
import { routeFullTurnsOn } from "./route-full-turns";
import { isJudgedVerdict, isMatchVerdict } from "../../app/lib/rollout-watch";
import { isTestConversation } from "../../app/lib/test-conversations";

export const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
export const isNightJst = (ms = Date.now()) => { const h = new Date(ms + 9 * 3600e3).getUTCHours(); return h >= 22 || h < 9; };

export const ITEM_COLS = "id,title,stage,owner,priority,switch_name,switch_default,next_step,blocker,done_at,updated_at,forecast_metric,forecast_leaf,forecast_writer_select,forecast_window_days,forecast_before,forecast_before_n,forecast_low,forecast_high,forecast_basis,forecast_at,forecast_start_at,measured_after,measured_n,measured_at,forecast_checks,forecast_verdict,forecast_gap_cause,forecast_gap_note,forecast_exam,progress_at,created_at";
export type ItemRow = ForecastItem & {
  done_at: string | null; updated_at: string; forecast_window_days: number | null; forecast_before_n: number | null; forecast_basis: string | null; forecast_at: string | null; forecast_start_at: string | null;
  measured_after: number | null; measured_n: number | null; measured_at: string | null; forecast_checks: Array<{ day: number; value: number | null; n: number | null; verdict: string; at: string; cause_hint?: string | null }> | null;
  forecast_verdict: string | null; forecast_gap_cause: string | null; forecast_gap_note: string | null; forecast_exam: Record<string, unknown> | null;
};
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
const normItem = (r: Record<string, unknown>): ItemRow => ({ ...(r as unknown as ItemRow), forecast_before: num(r.forecast_before), forecast_low: num(r.forecast_low), forecast_high: num(r.forecast_high), measured_after: num(r.measured_after) });

/** 見込みの付いた作業（数か葉のどちらかがある・done/dropped も突き合わせのため読む） */
export async function loadForecastItems(sb: SupabaseClient): Promise<ItemRow[]> {
  // 2026-12-24 作業員W1（KB 4dfe36db・統括役の頼み「見張りが読む所を先に」）: .limit(N>1000) は1回 1,000行で静かに切れる＝.range で全部読む（ちょうど .limit(1000) も同じ）
  const { data, error } = await fetchAllRowsResult<Record<string, unknown>>((a, b) => sb.from("work_items").select(ITEM_COLS).or("forecast_metric.not.is.null,forecast_leaf.not.is.null").order("id").range(a, b), { label: "metric-map work_items", enabled: true });
  if (error) throw new Error(`work_items: ${error.message}`);
  return ((data ?? []) as Array<Record<string, unknown>>).map(normItem);
}
/** 見込みの無い P0/P1 の作業（done・dropped を除く）。priority 0/1 を P0/P1 とみる */
export async function loadUnforecastTop(sb: SupabaseClient) {
  const { data } = await sb.from("work_items").select("id,title,owner,stage,priority,forecast_basis").in("priority", [0, 1]).is("forecast_metric", null).not("stage", "in", "(done,dropped)").limit(300);
  return (data ?? []) as Array<{ id: number; title: string; owner: string | null; stage: string; priority: number; forecast_basis: string | null }>;
}

/** 主の根を先に（同じ数の版が2つある時・11/23 統括役「主は端末の版」） */
export const rootsInOrder = (roots: readonly MapRootDef[] = MAP_ROOTS) => [...roots].sort((a, b) => Number(!!b.primary) - Number(!!a.primary));

/** 出所の台本の json から木を作る（端末の版＝作業員A の audit-aix-turn-judgment・申込までの地図＝作業員R の audit-route-progress-takeuchi）。
 *  台本は夜だけの重い読み＝ここは json を読むだけ。端末の版の場面は見張りの scene_key を番の id で引く（100番ほどの軽い読み） */
export async function buildTreeFromJson(sb: SupabaseClient, def: MapRootDef, rows: unknown[], o: { spec?: Array<{ id: string; conv?: string; at?: string; why?: string; tags?: unknown }> } = {}): Promise<{ nodes: MapNode[]; value: number | null; n: number; decided: Map<number, string>; minority: Map<number, { shape: string; majority: string; share: number; n: number }>; fixed: Map<number, string>; sides: Map<number, SideMark> } | null> {
  let decided = new Map<number, string>();
  let minority = new Map<number, { shape: string; majority: string; share: number; n: number }>();
  let fixed = new Map<number, string>();
  let sides = new Map<number, SideMark>();
  let turns: MapTurn[] = [];
  if (def.builder === "aix_turn_device") {
    const rs = rows as DeviceTurnRow[];
    // 少数側の形は返信の番も含めた竹内さん本人の全部の番で数える＝場面は全部の番の分を読む（200番ほど・id で引く軽い読み）
    const ids = [...new Set(rs.map((r) => r.id))];
    const scene = new Map<number, string | null>();
    const turnAt = new Map<number, { conv: string; at: number; last: number }>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await sb.from("line_watch_turns").select("id,scene_key,conversation_id,customer_turn_at,customer_last_at").in("id", ids.slice(i, i + 200));
      if (error) throw new Error(`line_watch_turns: ${error.message}`);
      for (const r of (data ?? []) as Array<{ id: number; scene_key: string | null; conversation_id: string; customer_turn_at: string; customer_last_at: string | null }>) { scene.set(r.id, r.scene_key); turnAt.set(r.id, { conv: r.conversation_id, at: Date.parse(r.customer_turn_at), last: Date.parse(r.customer_last_at ?? r.customer_turn_at) }); }
    }
    // 前24時間にお客様が物件を送ってきた番（少数側の名前の付いた形・作業員A と同じ網）: 会話ごとにお客様の発言だけを窓で読む（本文は印を見るだけ・出さない）
    const brought = new Set<number>();
    const burstText = new Map<number, string>(); // 番の最後のお客様の発言までの連投（作業員A の shapes.ts と同じ切り方・本文は形の印を見るだけ・出さない）
    const byConvT = new Map<string, Array<{ id: number; at: number; last: number }>>();
    for (const [id, x] of turnAt) byConvT.set(x.conv, [...(byConvT.get(x.conv) ?? []), { id, at: x.at, last: x.last }]);
    for (const [c, ts] of byConvT) {
      const lo = new Date(Math.min(...ts.map((t) => t.at)) - 86_400_000).toISOString(), hi = new Date(Math.max(...ts.map((t) => t.last)) + 1000).toISOString();
      const { data } = await sb.from("messages").select("sender,text,created_at,image_url").eq("conversation_id", c).gte("created_at", lo).lte("created_at", hi).order("created_at").limit(3000);
      const all = (data ?? []) as Array<{ sender: string; text: string | null; created_at: string; image_url: string | null }>;
      const marks = all.filter((m) => m.sender === "customer" && (BROUGHT_SHAPE_RE.test(String(m.text ?? "")) || !!m.image_url)).map((m) => Date.parse(m.created_at));
      for (const t of ts) {
        if (marks.some((at) => at <= t.at + 1000 && t.at - at <= 86_400_000)) brought.add(t.id);
        const upto = all.filter((m) => Date.parse(m.created_at) <= t.last + 1000);
        const burst: string[] = [];
        for (let k = upto.length - 1; k >= 0 && upto[k].sender === "customer"; k--) burst.unshift(String(upto[k].text ?? ""));
        burstText.set(t.id, burst.join("\n"));
      }
    }
    // 竹内さんの決定で正解を改めた番（作業員A の案）は外れと別に数える
    decided = o.spec ? decidedTurnIdsOf(rs as unknown as Array<{ id: number; conv: string; at: string }>, o.spec) : new Map();
    sides = sideOf(rs.map((r) => deviceMoveRowOf(r, scene.get(r.id) ?? null, { brought24h: brought.has(r.id), ackPlusCheck: ackPlusCheckPromiseOf(burstText.get(r.id) ?? "", (r as { prevPromise?: string[] }).prevPromise ?? []) })).filter((m) => !decided.has(m.id)));
    minority = new Map([...sides].filter(([, v]) => v.side === "minority").map(([k, v]) => [k, { shape: v.shape, majority: v.majority, share: v.share, n: v.n }]));
    fixed = fixedSinceOf(rs as unknown as Array<{ id: number; at: string }>);
    turns = deviceTurnsOf(rs, scene, new Set(decided.keys()), new Set(minority.keys()), new Set(fixed.keys()), new Set([...sides].filter(([, v]) => v.side === "split").map(([k]) => k)));
  } else if (def.builder === "feeling_scene" || def.builder === "appeal_scene") {
    turns = feelingAppealTurnsOf(rows as FeelingAppealRow[], def.builder === "feeling_scene" ? "feeling" : "appeal") as MapTurn[];
  } else if (def.builder === "pickup_understand") {
    turns = pickupUnderstandTurnsOf(rows as PickupUnderstandRow[]) as MapTurn[];
  } else if (def.builder === "situation_check") {
    turns = jsonTurnsOf(rows, ["under", "over"], "under");
  } else if (def.builder === "promise_map") {
    turns = promiseMapTurnsOf(rows);
  } else if (def.builder === "closing" || def.builder === "closing_early") {
    turns = closingTurnsOf(rows as Array<{ id: number; takeuchiClose: boolean; brainClose: boolean; closeHow: string | null; brainAct: string | null; level: string | null; gaps: string[] }>, def.builder);
  } else if (def.builder === "route_progress") {
    turns = routeProgressTurnsOf(rows as Array<RouteTurnRow & { outcome?: string | null; after?: string | null }>);
  } else if (def.builder === "route_next") {
    const rr = rows as RouteTurnRow[];
    const dm = o.spec ? decidedRouteIdxOf(rr, o.spec) : new Map<number, string>();
    decided = dm;
    turns = routeTurnsOf(rr, new Set(dm.keys()));
  } else if (def.builder === "reply_match") {
    // 2027-01-01 統括役（台帳 #2190 ①）: 返信の一致（reply_match_28d）を 場面 → 外れの型 → 原因 に（出所 scripts/audit-reply-match-tree.ts・純関数 app/lib/reply-match-map）
    turns = replyMatchTurnsOf(rows as ReplyMatchTreeRow[]);
  }
  else return null;
  const nodes = buildTree(turns, def);
  return { nodes, value: nodes[0]?.value ?? null, n: nodes[0]?.n ?? 0, decided, minority, fixed, sides };
}

const ccCache = new Map<string, ReturnType<typeof checkConductor>>();
/** json から作る根の出所の台本（どちらも読むだけ・LLM なし・main にある）。夜だけ・1日1回 */
export const JSON_SOURCES: Record<string, string> = { aix_turn_device: "scripts/audit-aix-turn-judgment.ts", route_next: "scripts/audit-route-progress-takeuchi.ts", route_progress: "scripts/audit-route-progress-takeuchi.ts",
  closing: "scripts/audit-closing-takeuchi.ts", closing_early: "scripts/audit-closing-takeuchi.ts", promise_map: "scripts/audit-promise-map.ts",
  feeling_scene: "scripts/audit-feeling-appeal-takeuchi.ts", appeal_scene: "scripts/audit-feeling-appeal-takeuchi.ts", situation_check: "scripts/audit-situation-check.ts",
  pickup_understand: "scripts/audit-pickup-understand-takeuchi.ts", reply_match: "scripts/audit-reply-match-tree.ts" };
/** 出力の欄の名前が --json でない台本（作業員L の約束の地図は --out） */
const JSON_OUT_FLAG: Record<string, string> = { promise_map: "out", situation_check: "out" };
const jsonCache = new Map<string, unknown[] | null>();
/** 台本の結果の行以外の数（作業員L の今どこの地図の unmeasured＝測れなかった竹内さん本人の番の数・takeuchi_turns＝竹内さん本人の番の数。番の数で、turns の欄×番とは数え方が違う） */
export const jsonMeta = new Map<string, { unmeasured?: number; takeuchi_turns?: number }>(); // 同じ台本・同じ窓は1晩に1回だけ回す（一致の木と進みの木は同じ json）
/** 出所の台本を回して json を読む（台本は営業時間には自分で窓を絞る＝昼の空流しは軽い）。止める: MAP_JSON_ROOTS=off */
export function runJsonSource(def: MapRootDef, days: number): unknown[] | null {
  const script = def.builder ? JSON_SOURCES[def.builder] : null;
  if (!script || !existsSyncMM(script)) return null;
  const ck = `${script}:${days}`;
  if (jsonCache.has(ck)) return jsonCache.get(ck) ?? null;
  const out = joinMM(tmpdirMM(), `map-${def.builder}-${process.pid}-${Date.now()}.json`);
  runTsxMM([script, `--days=${days}`, `--${JSON_OUT_FLAG[def.builder ?? ""] ?? "json"}=${out}`], 20 * 60_000);
  const raw = existsSyncMM(out) ? (JSON.parse(readFileSyncMM(out, "utf8")) as unknown) : null;
  // 約束の地図の json は { root, turns, nodes, table }＝turns を行に
  const rows = raw == null ? null : Array.isArray(raw) ? raw : (((raw as { turns?: unknown[] }).turns) ?? null);
  if (raw && !Array.isArray(raw)) { const m = raw as { unmeasured?: number; takeuchi_turns?: number }; if (m.unmeasured != null || m.takeuchi_turns != null) jsonMeta.set(script, { unmeasured: m.unmeasured, takeuchi_turns: m.takeuchi_turns }); }
  jsonCache.set(ck, rows);
  return rows;
}

/** 根1つの木を作る（台帳の読みで作れる根だけ＝conductor_aix）。値は出所のスクリプトと同じ数え方 */
export async function buildRootTree(def: MapRootDef, o: { sinceMs?: number; days?: number } = {}): Promise<{ nodes: MapNode[]; value: number | null; n: number } | null> {
  if (def.builder !== "conductor_aix") return null;
  if (o.days) def = { ...def, windowDays: o.days };
  // 同じ窓の読みは1回だけ（文の癖の版と端末の版で checkConductor を2回回さない＝夜の重い読みを増やさない）
  const ck = `${def.windowDays}:${o.sinceMs ?? ""}`;
  if (!ccCache.has(ck)) ccCache.set(ck, checkConductor(def.windowDays, o.sinceMs));
  const cc = await ccCache.get(ck)!;
  // 端末の版（writerSelect=device）は作業員A の devOf で選んだ番（turnsDevice・aixScoreDevice）
  const dev = def.writerSelect === "device";
  const src = dev ? cc.turnsDevice : cc.turns;
  const turns: MapTurn[] = src.map((t) => ({ id: t.id, kind: t.kind || "other", scene: sceneOfWatchKey(t.sceneKey, t.kind), miss: t.miss, cause: t.cause as MapCause | null }));
  const nodes = buildTree(turns, def);
  return { nodes, value: dev ? cc.aixScoreDevice : cc.aixScore, n: dev ? cc.aixTurnsDevice : cc.aixTurns };
}

/** 試験の問題の数を葉ごとに（exam_leaf_links）。付け替え元の根（端末の版は文の癖の版）に当てた問題も、葉の鍵を付け替えて数える */
export async function examCountByLeaf(sb: SupabaseClient, root: string): Promise<Map<string, number>> {
  const def = rootOf(root);
  const roots = [root, ...(def?.rebaseFrom ?? [])];
  const { data } = await sb.from("exam_leaf_links").select("root_metric,leaf_key").in("root_metric", roots).limit(5000);
  const m = new Map<string, number>();
  for (const r of (data ?? []) as Array<{ root_metric: string; leaf_key: string }>) { const k = rebaseKey(r.leaf_key, r.root_metric, root); m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
}

/** 木を metric_map_nodes に書く（日 × 根 × 書き手の選び方で入れ替え） */
export async function writeTree(sb: SupabaseClient, day: string, def: MapRootDef, nodes: MapNode[], ranked: RankedLeaf[], foundRows: Array<{ metric: string; value: number | null; detail?: { cause?: string } | null }> = []) {
  const rk = new Map(ranked.map((r) => [r.key, r]));
  const leafKeys = new Set(leavesOf(nodes).map((l) => l.key));
  const rows = nodes.map((x) => {
    const r = rk.get(x.key);
    const rel = leafKeys.has(x.key) ? relatedFoundationOf(x.key, foundRows) : [];
    return {
      day, root_metric: def.metric, writer_select: def.writerSelect, window_days: def.windowDays, node_key: x.key, parent_key: x.parent, depth: x.depth, dim: x.dim, val: x.val, label: x.label,
      n: x.n, ok: x.ok, misses: x.misses, value: x.value, is_leaf: leafKeys.has(x.key), hold: r?.hold ?? false, hole: r?.hole ?? false, gain: r?.gain ?? null, score: r?.score ?? null, rank: r?.rank ?? null,
      item_ids: r?.items ?? [], next_step: r?.nextStep ?? null, blocker: r?.blocker ?? null, exam_problems: r?.examProblems ?? null, detail: rel.length ? { foundation_gaps: rel.slice(0, 12) } : null,
    };
  });
  await sb.from("metric_map_nodes").delete().eq("day", day).eq("root_metric", def.metric).eq("writer_select", def.writerSelect);
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await sb.from("metric_map_nodes").insert(rows.slice(i, i + 200));
    if (error) throw new Error(`metric_map_nodes: ${error.message}`);
  }
  return rows.length;
}

/** 前に作った木（最新の日）を読む */
export async function readLatestTree(sb: SupabaseClient, root: string, writer: WriterSelect) {
  const { data: d } = await sb.from("metric_map_nodes").select("day").eq("root_metric", root).eq("writer_select", writer).order("day", { ascending: false }).limit(1);
  const day = (d?.[0] as { day?: string } | undefined)?.day ?? null;
  if (!day) return { day: null, rows: [] as Array<Record<string, unknown>> };
  const { data } = await sb.from("metric_map_nodes").select("*").eq("root_metric", root).eq("writer_select", writer).eq("day", day).order("depth").limit(3000);
  return { day, rows: (data ?? []) as Array<Record<string, unknown>> };
}
export const nodesFromRows = (rows: ReadonlyArray<Record<string, unknown>>): MapNode[] => rows.map((r) => ({
  key: String(r.node_key), parent: (r.parent_key as string | null) ?? null, depth: Number(r.depth), dim: (r.dim as MapNode["dim"]) ?? null, val: (r.val as string | null) ?? null, label: String(r.label ?? ""),
  n: Number(r.n), ok: Number(r.ok), misses: Number(r.misses), value: num(r.value),
}));

/** quality_daily の最新（数の名前・範囲） */
export async function latestQd(sb: SupabaseClient, metric: string, scope: string, sinceDay?: string) {
  let q = sb.from("quality_daily").select("day,value,n,source").eq("metric", metric).eq("scope", scope).order("day", { ascending: false }).limit(1);
  if (sinceDay) q = q.gte("day", sinceDay);
  const { data } = await q;
  const r = (data?.[0] ?? null) as { day: string; value: number | null; n: number | null; source: string | null } | null;
  return r ? { ...r, value: num(r.value) } : null;
}

/** 前方一致の根（欄ごとの数の束）の最新（3日以内・名前ごとに最新1行） */
export async function latestQdPrefix(sb: SupabaseClient, prefix: string, scope: string, now = Date.now()) {
  const { data } = await sb.from("quality_daily").select("day,metric,value,n").like("metric", `${prefix}%`).eq("scope", scope).gte("day", jstDay(now - 3 * 86_400_000)).order("day", { ascending: false }).limit(500);
  const seen = new Map<string, { day: string; metric: string; value: number | null; n: number | null }>();
  for (const r of (data ?? []) as Array<{ day: string; metric: string; value: number | null; n: number | null }>) if (!seen.has(r.metric)) seen.set(r.metric, { ...r, value: num(r.value) });
  return [...seen.values()];
}

/** 作業が本番に入った時刻: forecast_start_at → done_at → 段が on になった時（work_item_events） */
export async function startAtOf(sb: SupabaseClient, it: ItemRow): Promise<number | null> {
  if (it.forecast_start_at) return Date.parse(it.forecast_start_at);
  if (it.done_at) return Date.parse(it.done_at);
  const { data } = await sb.from("work_item_events").select("at").eq("item_id", it.id).eq("to_stage", "on").order("at", { ascending: true }).limit(1);
  const at = (data?.[0] as { at?: string } | undefined)?.at;
  if (at) return Date.parse(at);
  // 2026-12-07 作業員D（竹内さんの決定 12/07「改善の循環を速く」②）: 台帳の段の記録が無くても、段の表（rollout_overrides）で off 以外にした時を本番に入った時とみなす
  //   （例 #641 AIX_SHOULD_BE_HAND_V2 は on なのに台帳の on の記録が無く、7日の突き合わせに一度も届いていなかった）
  if (it.switch_name) {
    const { data: ro } = await sb.from("rollout_overrides").select("stage,updated_at").eq("switch_name", it.switch_name).limit(1);
    const r = (ro?.[0] ?? null) as { stage?: string | null; updated_at?: string | null } | null;
    if (r?.updated_at && String(r.stage ?? "").trim().toLowerCase() !== "off") return Date.parse(r.updated_at);
  }
  return null;
}
/** 2026-12-07 作業員D: 見込みの幅が無い作業の「前の値」（forecast_before か、本番に入る前の日までの quality_daily の最新） */
async function beforeValueOf(sb: SupabaseClient, it: ItemRow, scope: string, startMs: number): Promise<number | null> {
  if (it.forecast_before != null) return it.forecast_before;
  const { data } = await sb.from("quality_daily").select("value").eq("metric", it.forecast_metric!).eq("scope", scope).lt("day", jstDay(startMs)).order("day", { ascending: false }).limit(1);
  return num((data?.[0] as { value?: unknown } | undefined)?.value ?? null);
}

/** 見込みの幅が無い作業の悪化の線（前の値からの下げ幅・pt） */
export const NO_BAND_TOL = 2;
export type ForecastCheckOut = { lines: string[]; fix: string[]; checked: number; inBand: number; due: number; misses: Array<{ id: number; title: string; owner: string | null; verdict: string; value: number | null; low: number | null; high: number | null; hint: MapCause | null }>;
  /** 2026-12-24 W1（#1591・決め 3）: 細い（n<MIN_N）として pending から外した見込み（別に数える・突き合わせ済みに入れない）・今回外した数・切替 FORECAST_WATCH_TURNS */
  thin: number; swept: number; watchOn: boolean };
/** 2026-12-24 作業員W1（#1591・決め 3）: 見張りの番（判定のある番・テスト用の会話を除く）を sinceMs から読む。読むのは会話の id・時刻・判定だけ（本文は読まない） */
export async function loadWatchTurnsLite(sb: SupabaseClient, sinceMs: number): Promise<WatchTurnLite[]> {
  const { data, error } = await fetchAllRowsResult<{ conversation_id: string; customer_turn_at: string; verdict: string | null }>((a, b) => sb.from("line_watch_turns").select("conversation_id,customer_turn_at,verdict").gte("customer_turn_at", new Date(sinceMs).toISOString()).order("id").range(a, b), { label: "forecast watch turns", enabled: true });
  if (error) throw new Error(`line_watch_turns: ${error.message}`);
  return (data ?? []).filter((t) => isJudgedVerdict(t.verdict) && !isTestConversation(t.conversation_id)).map((t) => ({ at: Date.parse(t.customer_turn_at), match: isMatchVerdict(t.verdict) }));
}
/** 見張りの番を読む窓（14日の突き合わせの前の7日＋朝の1枚が止まった日の分の余り） */
export const WATCH_TURNS_READ_DAYS = 45;
/**
 * 見込みの突き合わせ: 本番に入って 7日・14日経った作業の実測を、同じ数え方・同じ書き手の選び方で出し、幅の外なら要確認に。
 *   builder のある根（AIX の番の一致）は、本番に入った後の番だけで数え直す（60日の窓に前の番を混ぜない）。ほかは quality_daily の入った後の最新。
 *   原因の候補は、後の木で作業の葉の下に残った外れの一番多い原因（決めるのは人: work-items.ts --forecast-cause）
 */
export async function forecastCheck(sb: SupabaseClient, items: ItemRow[], o: { now?: number; write?: boolean; night?: boolean; watchOn?: boolean; watchTurns?: WatchTurnLite[] | null } = {}): Promise<ForecastCheckOut> {
  const now = o.now ?? Date.now();
  const out: ForecastCheckOut = { lines: [], fix: [], checked: 0, inBand: 0, due: 0, misses: [], thin: 0, swept: 0, watchOn: false };
  // 2026-12-24 作業員W1（台帳 #1591・統括役の決め 3・C 確かめ）: 切替 FORECAST_WATCH_TURNS（名簿・既定 all・=off で 12/24 の形）。on の時:
  //   ① 窓を過ぎた細い pending（core:conductor_aix の物・14日を過ぎて n<MIN_N の物）を pending から外す（verdict NULL＋注の頭 THIN_NOTE・別の物差しで判定し直さない）
  //   ② core:conductor_aix の見込みは判定に使わない（値は毎朝の core:conductor_aix の行に記録として残る）
  //   ③ watch:match_7d の見込みは見張りの番で判定する（forecast-watch-turns.watchWindowVerdict・夜だけ）
  const watchOn = o.watchOn ?? (await forecastWatchTurnsOn().catch(() => false));
  out.watchOn = watchOn;
  if (watchOn) {
    const groups = new Map<string, number[]>();
    for (const it of items) {
      const sw = thinSweepOf(it, now);
      if (!sw.thin) continue;
      const note = thinNoteOf(sw.reason, now, it.forecast_gap_note);
      it.forecast_verdict = null; it.forecast_gap_note = note; // 書けなくても今回の数えでは細い物として扱う
      out.swept++;
      groups.set(note, [...(groups.get(note) ?? []), it.id]);
    }
    if (out.swept) {
      if (o.write && o.night) {
        let wrote = 0;
        for (const [note, ids] of groups) for (let i = 0; i < ids.length; i += 200) {
          const part = ids.slice(i, i + 200);
          const { error } = await sb.from("work_items").update({ forecast_verdict: null, forecast_gap_note: note, updated_at: new Date(now).toISOString() }).in("id", part).eq("forecast_verdict", "pending");
          if (error) out.lines.push(`  細い見込みを外せない: ${error.message}`); else wrote += part.length;
        }
        out.lines.push(`- 細い（n<MIN_N）見込みを pending から外した ${wrote}/${out.swept}（窓を過ぎた core:conductor_aix の物・14日を過ぎて n<MIN_N の物・別の物差しで判定し直さない）`);
      } else out.lines.push(`- 細い（n<MIN_N）見込み ${out.swept} を pending から外す（${o.write ? "昼は書かない＝夜の朝の1枚で書く" : "数えるだけ・--write で書く"}）`);
    }
  }
  let watchTurns: WatchTurnLite[] | null = o.watchTurns ?? null, watchErr: string | null = null;
  const getWatchTurns = async (): Promise<WatchTurnLite[] | null> => {
    if (watchTurns || watchErr) return watchTurns;
    try { watchTurns = await loadWatchTurnsLite(sb, now - WATCH_TURNS_READ_DAYS * 86_400_000); } catch (e) { watchErr = e instanceof Error ? e.message : String(e); }
    return watchTurns;
  };
  for (const it of items) {
    if (isThinForecast(it)) { out.thin++; continue; } // 細い物は別に数える（突き合わせ済みにも保留にも入れない・判定し直さない）
    const checks = it.forecast_checks ?? [];
    out.checked += checks.length ? 1 : 0;
    if (checks.length && checks[checks.length - 1].verdict === "in") out.inBand++;
    if (!it.forecast_metric) continue;
    const start = await startAtOf(sb, it);
    const due = dueChecksOf(start, now, checks.map((c) => c.day));
    if (!due.length) continue;
    out.due++;
    const def = rootOf(it.forecast_metric);
    const writer = (it.forecast_writer_select ?? def?.writerSelect ?? "style") as WriterSelect;
    if (def && writer !== def.writerSelect) { out.lines.push(`- #${it.id}: 書き手の選び方が違う（見込み ${writer}・数 ${def.writerSelect}）→ 突き合わせない`); continue; }
    let value: number | null = null, n: number | null = null, hint: MapCause | null = null;
    let low = it.forecast_low, high = it.forecast_high, bandNote = "";
    let preset: ForecastVerdict | null = null;
    let add: NonNullable<ItemRow["forecast_checks"]> | null = null;
    if (it.forecast_metric === WATCH_FORECAST_METRIC) {
      // 2026-12-24 W1（#1591・決め 3）: 見張りの番で突き合わせる（突き合わせの日ごとに、その日の前の7日と本番に入る前の7日を比べる）
      if (!o.night) { out.lines.push(`- #${it.id}: ${due.join("・")}日の突き合わせは夜に回す（見張りの番の読み）`); continue; }
      const turns = await getWatchTurns();
      if (!turns) { out.lines.push(`- #${it.id}: 見張りの番を読めない（${watchErr ?? "?"}）→ 次の朝に突き合わせる`); continue; }
      const rs = due.map((d) => ({ d, r: watchWindowVerdict(turns, start!, d, { low: it.forecast_low, high: it.forecast_high }) }));
      const last = rs[rs.length - 1].r;
      value = last.value; n = last.n; low = last.low; high = last.high; bandNote = last.note; preset = last.verdict;
      add = rs.map(({ d, r }) => ({ day: d, value: r.value, n: r.n, verdict: r.verdict, at: new Date(now).toISOString(), cause_hint: null }));
    } else if (def?.builder === "conductor_aix") {
      if (watchOn) { out.lines.push(`- #${it.id}: core:conductor_aix は判定に使わない（12/24 統括役の決め 3・値は毎朝の core:conductor_aix の行に残る）→ 窓を過ぎたら細い物として外す`); continue; }
      if (!o.night) { out.lines.push(`- #${it.id}: ${due.join("・")}日の突き合わせは夜に回す（重い読み）`); continue; }
      const t = await buildRootTree(def, { sinceMs: start! });
      value = t?.value ?? null; n = t?.n ?? null;
      if (t) hint = gapCauseHintOf(t.nodes, it.forecast_leaf ?? def.metric);
    } else {
      // json から作る根（端末の版・申込までの地図）は数が quality_daily の map:<根>:value にある
      const q = (await latestQd(sb, it.forecast_metric, def?.qdScope ?? "all", jstDay(start! + 7 * 86_400_000))) ?? (await latestQd(sb, `map:${it.forecast_metric}:value`, "all", jstDay(start! + 7 * 86_400_000)));
      value = q?.value ?? null; n = q?.n ?? null;
    }
    // 2026-12-07 作業員D: 見込みの幅が無い作業は「前の値から下がらないこと」を幅にする（前の値 −${NO_BAND_TOL}pt を下回れば悪化）
    //   2026-12-24 W1: 見張りの番の見込み（preset）は watchWindowVerdict が幅と答えを出す（線は max(2pt, 2.5×SE)）
    if (preset === null && (low == null || high == null)) {
      const before = await beforeValueOf(sb, it, def?.qdScope ?? "all", start!);
      if (before == null) { out.lines.push(`- #${it.id}: 見込みの幅も前の値も無い（${it.forecast_metric}）→ 突き合わせない`); continue; }
      low = Math.round((before - NO_BAND_TOL) * 10) / 10; high = Number.POSITIVE_INFINITY; bandNote = `（幅なし→前の値 ${before} から −${NO_BAND_TOL}pt まで）`;
    }
    const verdict: ForecastVerdict = preset ?? forecastVerdictOf(low, high, value, n);
    add ??= due.map((d) => ({ day: d, value, n, verdict, at: new Date(now).toISOString(), cause_hint: hint }));
    out.lines.push(`- #${it.id} ${it.title.slice(0, 40)}: ${due.join("・")}日後 ${value ?? "—"}%（n ${n ?? "—"}）・見込み ${low ?? "—"}〜${high != null && Number.isFinite(high) ? high : ""}${bandNote} → ${verdict === "in" ? "幅の中" : verdict === "below" ? "下に外れ" : verdict === "above" ? "上に外れ" : "判断保留（n が小さい・数が無い）"}${hint && verdict !== "in" ? `・原因の候補 ${MAP_CAUSE_JA[hint]}` : ""}`);
    if (verdict === "below" || verdict === "above") {
      out.misses.push({ id: it.id, title: it.title, owner: it.owner, verdict, value, low, high: high != null && Number.isFinite(high) ? high : null, hint });
      // 2026-12-07 作業員D: on の直しが下に外れた（悪化）＝統括役への戻す候補の1行
      if (verdict === "below" && it.stage === "on") out.fix.push(`戻す候補（統括役へ）: #${it.id} ${it.switch_name ?? it.title.slice(0, 30)}（${due.join("・")}日後 ${value}% が ${low} を下回った・n ${n ?? "—"}）`);
      out.fix.push(`見込みの外れ: #${it.id}（${value}% が ${low}〜${high != null && Number.isFinite(high) ? high : ""} の${verdict === "below" ? "下" : "上"}）→ 原因を4つ（材料／読み違い／判断／数え方）に分けて --forecast-cause で記録（${it.owner ?? "統括役"}）`);
    }
    if (o.write) {
      const { error } = await sb.from("work_items").update({ forecast_checks: [...checks, ...add], measured_after: value, measured_n: n, measured_at: new Date(now).toISOString(), forecast_verdict: verdict, updated_at: new Date(now).toISOString() }).eq("id", it.id);
      if (error) out.lines.push(`  書けない: ${error.message}`);
    }
  }
  return out;
}

export type QdOut = { day: string; metric: string; scope: string; value: number | null; n: number | null; detail?: Record<string, unknown> | null };
const holdJa = (r: RankedLeaf) => `${r.hold ? "［判断保留 n<5］" : ""}${r.hole ? (r.idleOnly ? "［穴・行だけ］" : "［穴］") : ""}`;
export const leafLine = (r: RankedLeaf) => `${r.rank}. ${r.key.split("/").slice(1).join(" › ") || r.key}｜n ${r.n}・外れ ${r.misses}・伸びしろ ${r.gain}（直る見込み ${Math.round(r.fixShare * 100)}%）・費用 ${r.cost}・点 ${r.score}${holdJa(r)}${r.examProblems ? `・試験の問題 ${r.examProblems}` : "・試験の問題 0"}${r.blocker ? `・止まり: ${r.blocker}` : ""}\n     → ${r.nextStep}`;

/**
 * 毎日の地図（self-improve の芯から）: 根ごとに木を作る（夜・1日1回）か前の木を読み、作業の見込みと合わせて葉に順位を付ける。
 *   要確認: 子を足して親に戻らない（数え方の誤り）・穴（作業の無い大きな葉）・見込みの外れ・見込みの無い P0/P1。
 *   quality_daily: map:<根>:value / :sum_mismatch / :holes / :hold / :rank<1..5>（detail に葉の鍵と次の一手）・forecast:items / :due / :checked / :in_band / :no_forecast_p01
 */
export async function mapDaily(sb: SupabaseClient, o: { now?: number; write?: boolean; night?: boolean; force?: boolean; days?: number; roots?: string[]; env?: Record<string, string | undefined> } = {}) {
  const now = o.now ?? Date.now(), day = jstDay(now), night = o.night ?? isNightJst(now);
  const lines: string[] = [], fix: string[] = [], qd: QdOut[] = [], holes: Array<{ title: string; owner: string; next: string; reach: "未確認" | "届いている" | "届いていない"; misses: number; leaf?: string }> = [],
    // 2026-12-07 作業員L 2代目（竹内さんの決定 12/07・統括役の決め ③）: 朝の1枚で「持ち主を決める」と出た葉（作業の無い・穴の葉）＝弱い葉の台帳の候補（self-improve が weak-leaf-ledger で行にする）
    weakLeaves: Array<{ key: string; n: number; misses: number; rootOwner: string }> = [],
    // 2026-12-31 統括役（#2162）: 地図の穴の行を閉じる手の材料（根ごとの今朝の木と、穴の行が無いとして穴にする鍵）
    holeTrees: HoleTree[] = [];
  // 2026-11-23 作業員N2（KB 0f38f47f）: 統括の学びの葉の印（現行の conductor_lessons.leaf_keys・軽い読み）＝穴が統括に届いているかの元
  //   2026-11-23 作業員P の holeReachOf（学びの葉の印・葉の材料の行が連携の地図の見張りでつながっているか＝2つの道）。読みは cache に1回だけ
  const reachCache: { lessons?: string[]; linkage?: LinkageStatus | null } = {};
  const items = await loadForecastItems(sb);
  const { data: fq } = await sb.from("quality_daily").select("metric,value,detail").like("metric", "found:%:%:%").gte("day", jstDay(now - 3 * 86_400_000)).limit(800);
  const foundRows = ((fq ?? []) as Array<{ metric: string; value: number | null; detail?: { cause?: string } | null }>).map((r) => ({ ...r, value: num(r.value) }));
  for (const def of rootsInOrder().filter((r) => !o.roots || o.roots.includes(r.metric))) {
    const its = def.dims.length ? itemsForRoot(items, def) : items.filter((it) => it.forecast_metric === def.metric || (it.forecast_leaf ?? "").split("/")[0] === def.metric);
    if (def.prefix) {
      const qs = await latestQdPrefix(sb, def.metric, def.qdScope, now);
      // 束の根は数があるものだけ1行（竹内さんの1枚は短く）
      if (qs.length) lines.push(`- ${def.label}: ${qs.slice(0, 6).map((q) => `${q.metric.slice(def.metric.length)} ${q.value ?? "—"}`).join("・")}${qs.length > 6 ? ` ほか${qs.length - 6}` : ""}`);
      continue;
    }
    if (!def.builder) {
      const q = await latestQd(sb, def.metric, def.qdScope);
      if (q) lines.push(`- ${def.label}: 今 ${q.value ?? "—"}（${q.n ?? "—"}番・${q.day}）${its.some((i) => i.forecast_low != null) ? `・見込み ${its.filter((i) => i.forecast_low != null).map((i) => `${i.forecast_low}〜${i.forecast_high}`).join("／")}` : ""}`);
      continue;
    }
    let nodes: MapNode[] = [], built = false, value: number | null = null, n: number | null = null;
    const prev = await readLatestTree(sb, def.metric, def.writerSelect);
    // 夜（JST 22〜9時）に1日1回だけ作る（今日の木があれば作らない・force は空流しの確かめ用）。昼は前の木を読むだけ（60日の重い読みをしない）
    if (night && (prev.day !== day || o.force)) {
      if (def.builder === "conductor_aix") {
        const t = await buildRootTree(def, { days: o.days });
        if (t) { nodes = t.nodes; value = t.value; n = t.n; built = true; }
      } else if (def.builder && JSON_SOURCES[def.builder] && (process.env.MAP_JSON_ROOTS ?? "on").toLowerCase() !== "off") {
        // 11/23 統括役: json から作る根（端末の版＝作業員A・申込までの地図＝作業員R）も出所の台本を夜に回して毎晩作る
        try {
          const rows = runJsonSource(def, o.days ?? def.windowDays);
          const spec = existsSyncMM("scripts/brain-exam/spec.json") ? (JSON.parse(readFileSyncMM("scripts/brain-exam/spec.json", "utf8")) as Array<{ id: string; conv?: string; at?: string; why?: string; tags?: unknown }>) : undefined;
          const t = rows?.length ? await buildTreeFromJson(sb, def, rows, { spec }) : null;
          if (t) { nodes = t.nodes; value = t.value; n = t.n; built = true; }
          else lines.push(`- ${def.label}: 出所の台本の行が無い（${JSON_SOURCES[def.builder]}）`);
        } catch (e) { lines.push(`- ${def.label}: 出所の台本が止まった（${e instanceof Error ? e.message.slice(0, 80) : e}）`); }
      }
    }
    // json から作る根（端末の版・申込までの地図）は work-items.ts --map-build で作った木を読む（出所の台本が main に入ったら夜に作る）
    if (!built) { nodes = nodesFromRows(prev.rows); value = nodes[0]?.value ?? null; n = nodes[0]?.n ?? null; }
    if (!nodes.length) { lines.push(`- ${def.label}: 木がまだ無い（${def.builder === "conductor_aix" ? "夜に作る" : "work-items.ts --map-build で出所の json から作る"}）`); continue; }
    const examByLeaf = await examCountByLeaf(sb, def.metric);
    // 2027-01-02 作業員W1（統括役の頼み・#2235 の続き「台帳に行が1本あれば穴ではない、と数えている」）: 見せる側（次の手の字・穴の数・木の印）は
    //   動いていない todo の行を葉の作業に数えない順位（ranked・hs）。行を作る側（地図の穴の行・弱い葉の台帳・穴の行を閉じる手の材料）は今まで通り
    //   行が1本あれば覆う順位（rankedCover・hsCover）＝同じ葉の行がもうあるので新しい行は作らない（app/lib/metric-map の mapHoleSplitOf）
    const split = mapHoleSplitOf(nodes, its, { examByLeaf, writerSelect: def.writerSelect, nowMs: now });
    const ranked = split.ranked, rankedCover = split.cover;
    const bad = sumMismatches(nodes);
    const hs = split.holes, hsCover = split.coverHoles;
    const idleLine = idleHoleLineOf(split.idleHoles, leafJa);
    // 11/23 統括役: 竹内さんが読む形（短い日本語・数と理由）。主でない版（並べて見る用）は1行だけ
    const top = nodes[0];
    if (def.compare && !def.primary) {
      lines.push(`- 並べて見る（${def.label.replace(/（.*$/, "")}${def.writerSelect === "style" ? "・文の癖で選んだ番" : def.writerSelect === "device" ? "・端末の記録で選んだ番" : ""}）: ${value ?? "—"}%（${top.n}番中 ${top.ok}番）`);
    } else {
      const mb = missBreakdownOf(nodes);
      const aside = [mb.decided ? `竹内さんの決定で正解が変わった ${mb.decided}` : "", mb.minority ? `竹内さんが少数側 ${mb.minority}` : "", mb.split ? `竹内さんご自身が割れている ${mb.split}` : "", mb.timed ? `時刻で送る物 ${mb.timed}` : "", mb.fixed_since ? `今は直っている前の番 ${mb.fixed_since}` : "", mb.two_stage_draft ? `ブレインも2段の約束を書いていた ${mb.two_stage_draft}` : "", mb.staff_only ? `スタッフだけが知る結果 ${mb.staff_only}` : ""].filter(Boolean);
      // 見込みは作業ごとに1行（部品に割った作業も元の作業として1回だけ）
      const uniq = [...new Map(its.filter((i) => i.forecast_low != null).map((i) => [i.id, i])).values()].sort((a, b) => (b.forecast_high ?? 0) - (a.forecast_high ?? 0));
      // built_off の正本は scripts/work-items.ts（台帳の段の日本語・2027-01-02 #2252）
      const STAGE_JA: Record<string, string> = { todo: "まだ", building: "作っている", built_off: "作った（off）", testing: "試験中", passed: "試験を通った", on: "本番 on", waiting_owner: "竹内さん待ち", blocked: "止まっている" };
      const rng = (i: ForecastItem) => (i.forecast_low === i.forecast_high ? `${i.forecast_low}%` : `${i.forecast_low}〜${i.forecast_high}%`);
      lines.push(`### ${def.label.replace(/（.*$/, "")}${def.primary ? "（主の数）" : ""}`,
        def.okLabel
          ? (top.n ? `- 今 ${value ?? "—"}%（${top.n}番中 ${top.ok}番が${def.okLabel}）。${def.missLabel ?? "進まなかった"} ${top.misses}番` : `- まだ数が無い（番が0・出所 ${def.source.split("（")[0]} を夜に回す）`)
          : `- 今 ${value ?? "—"}%（${top.n}番中 ${top.ok}番が竹内さんと同じ一手）。外れ ${top.misses}番のうち 直す所 ${mb.real}${aside.length ? `・分けて外した ${aside.join("・")}` : ""}`,
        // 2026-11-25 作業員A（統括役の頼み）: 今の数え方は消さず、ブレインも2段の約束を書いていた番を合うに数えた一致を並べる
        ...(mb.two_stage_draft && top.n ? [`- 並べて見る（ブレインも2段の約束を書いていた番を合うに数える）: ${Math.round(((top.ok + mb.two_stage_draft) / top.n) * 1000) / 10}%（${top.n}番中 ${top.ok + mb.two_stage_draft}番）`] : []),
        // 2026-11-25 作業員A（統括役の決め）: ④スタッフだけが知る結果を数えない一致も並べる（今の数え方は消さない）
        ...(mb.staff_only && top.n > mb.staff_only ? [`- 並べて見る（2段を合うに・スタッフだけが知る結果 ${mb.staff_only}番を数えない）: ${Math.round(((top.ok + mb.two_stage_draft) / (top.n - mb.staff_only)) * 1000) / 10}%（${top.n - mb.staff_only}番中 ${top.ok + mb.two_stage_draft}番）`] : []),
        ...uniq.slice(0, 4).map((i) => `- 見込み${(i.forecast_exam as { phase?: string } | null)?.phase ? `（${(i.forecast_exam as { phase?: string }).phase}）` : ""} #${i.id}（${STAGE_JA[i.stage] ?? i.stage}）: ${i.forecast_before ?? "—"}% → ${rng(i)}${i.blocker ? `・止まり: ${String(i.blocker).slice(0, 30)}` : ""}`),
        ...ranked.slice(0, 3).map((r, k) => { const it = r.items.length ? its.find((x) => x.id === r.items[0]) ?? null : null; // 葉に近い作業が先頭（rankLeaves の並び）
          return `- 次の一手 ${k + 1}: ${leafJa(r.key)}（外れ ${r.misses}${r.hold ? "・数が少ない" : ""}）→ ${r.idleOnly ? `穴のまま・行だけ ${(r.idleItems ?? []).slice(0, 2).map((x) => `#${x.id}（${x.days ?? "?"}日）`).join("・")}（動いていない todo・新しい行は作らない）` : r.hole || !it ? "作業がまだ無い所（持ち主を決める）" : `#${it.id}（${STAGE_JA[it.stage] ?? it.stage}${it.blocker ? `・止まり: ${String(it.blocker).slice(0, 20)}` : ""}）`}`; }),
        ...(hs.some((h) => !h.idleOnly) ? [`- 作業がまだ無い所: ${hs.filter((h) => !h.idleOnly).slice(0, 4).map((h) => `${leafJa(h.key)}（${h.misses}）`).join("・")}`] : []),
        ...(idleLine ? [idleLine] : []),
        ...(bad.length ? [`- ⚠ 数え方の点検: 子を足して親に戻らない所 ${bad.length}（数え方の誤り）`] : []));
    }
    // 弱い葉の台帳の候補は今まで通り（行が1本あれば覆う順位 rankedCover）＝動いていない行の葉で新しい行を作らない（2027-01-02 W1）
    if (!(def.compare && !def.primary)) for (const r of rankedCover) if (r.hole || !r.items.length) weakLeaves.push({ key: r.key, n: r.n, misses: r.misses, rootOwner: def.owner });
    for (const b of bad) fix.push(`地図の数え方の誤り: ${b.key} の子の合計 n ${b.childN}/${b.n}・外れ ${b.childMisses}/${b.misses} → ${def.owner}`);
    // 並べて見る用の版（主でない compare 付き）の穴は台帳に足さない（主の版と重なる）
    // 2026-11-23 作業員N2（竹内さんの決定 KB 0f38f47f・統括役の頼み・作業員P と揃えた）: 上位3つの線を外し、本当の外れが3以上の穴を全部台帳へ（題で重ねない・--write の時だけ）。
    //   持ち主は葉の持ち主の案（ownerOfLeaf）・統括に届いているか（leafReachOf・conductor_lessons の現行の leaf_keys）を必ず付ける。止める: MAP_HOLES_ALL=off（前の上位3つ・根の持ち主）
    const holesAll = (o.env ?? process.env).MAP_HOLES_ALL?.trim().toLowerCase() !== "off";
    // 2026-11-23 統括役の決め（案b）: 申込までの地図の進みの根は、作業員A の弱い駅の線（n10以上・前の週より5pt下がった／止まり＋離れが過半数）も穴の理由にする。
    //   弱い駅は駅の鍵で1つの穴（その駅の下の葉の穴は出さない）。前の週の進みは A の数 route:station:<駅>:progress（scope takeuchi・7日前）
    let weak: Array<{ key: string; n: number; misses: number; reasons: string[] }> = [];
    if (holesAll && def.builder === "route_progress" && !(def.compare && !def.primary)) {
      const { data: pq } = await sb.from("quality_daily").select("metric,value,n").like("metric", "route:station:%:progress").eq("scope", "takeuchi").eq("day", jstDay(now - 7 * 86_400_000)).limit(300);
      const prev = new Map(((pq ?? []) as Array<{ metric: string; value: number | null; n: number | null }>).map((r) => [r.metric.replace(/^route:station:/, "").replace(/:progress$/, ""), { n: r.n ?? 0, value: num(r.value) }]));
      weak = weakStationHolesOf(nodes, prev);
    }
    // 台帳に足す地図の穴は今まで通り（行が1本あれば覆う hsCover）＝穴のまま・行だけの葉に新しい行を作らない（2027-01-02 W1・統括役「新しい行は作らず」）
    const holeList: Array<{ key: string; n: number; misses: number; reasons?: string[] }> = [
      ...weak,
      ...(def.compare && !def.primary ? [] : holesAll ? hsCover.filter((x) => x.misses >= 3) : hsCover.slice(0, 3)).filter((h) => !weak.some((w) => h.key === w.key || h.key.startsWith(`${w.key}/`))),
    ];
    // 2026-12-31 統括役（台帳 #2162・柱9）: 地図の穴の行を閉じる手の材料（weak-leaf-ledger.mapHoleLedgerClose）＝地図の穴の行が無いとして今朝の点検が穴にする鍵
    //   （作る側と同じ rankLeaves・holesOf・HOLE_MISSES・弱い駅）と今朝の木の葉。並べて見る用の版（穴を足さない）は入れない
    if (!(def.compare && !def.primary)) {
      const noHoleRows = its.filter((it) => !String((it as { title?: string | null }).title ?? "").startsWith(HOLE_TITLE_HEAD));
      const r0 = noHoleRows.length === its.length ? rankedCover : rankLeaves(nodes, noHoleRows, { examByLeaf, writerSelect: def.writerSelect });
      const keys0 = holesOf(r0, nodes).filter((h) => !h.hold && h.misses >= HOLE_MISSES).map((h) => h.key);
      holeTrees.push({ root: def.metric, day: built ? day : prev.day, fresh: built || prev.day === day, nodes: nodes.map((x) => ({ key: x.key, n: x.n, misses: x.misses })), holeKeys: [...new Set([...keys0, ...weak.map((w) => w.key)])] });
    }
    for (const h of holeList) {
      const own = holesAll ? ownerOfLeaf(h.key, def.owner) : { owner: def.owner, why: "根の持ち主" };
      const rr = await holeReachOf(sb, h.key, reachCache).catch(() => ({ reach: "未確認" as const, via: null, cutRows: [] as string[] }));
      const reach = rr.reach;
      fix.push(`地図の穴: ${h.key}（外れ ${h.misses}・作業も見込みも無い・統括に届いているか ${reach}${rr.cutRows?.length ? `・切れている材料 ${rr.cutRows.slice(0, 3).join("・")}` : ""}）→ 持ち主の案 ${own.owner}（${own.why}）`);
      holes.push({ title: `地図の穴: ${h.key}`, owner: own.owner, reach, misses: h.misses, leaf: h.key /* 2026-12-07 作業員L 2代目（統括役の決め ①）: 葉の鍵を forecast_leaf に＝地図の順位が行を葉に結ぶ */, next: `外れ ${h.misses}/${h.n}・${h.reasons?.length ? `弱い駅（${h.reasons.join("・")}）` : "作業も見込みも無い葉"}（台帳 #610 の地図）・持ち主の案 ${own.owner}（${own.why}）・統括に届いているか ${reach} → 外れの番を実物で読み、原因の4つで直しを作る` });
    }
    // 2026-11-25 作業員A（統括役の頼み）: 前の日の数と数え方の版が違えば印の1行（数の detail.count_version）
    try {
      const { data: pv } = await sb.from("quality_daily").select("day,detail").eq("metric", `map:${def.metric}:value`).eq("scope", "all").lt("day", day).order("day", { ascending: false }).limit(1);
      const prevRow = (pv ?? [])[0] as { detail?: { count_version?: string | null } | null } | undefined;
      const vl = countVersionLine(prevRow?.detail?.count_version ?? null, countVersionOf(def.metric, { routeFullTurns: routeFullTurnsOn() }), !!prevRow);
      if (vl) lines.push(vl);
    } catch { /* 版の印は読めなくても1枚は出す */ }
    if (built && o.write) await writeTree(sb, day, def, nodes, ranked, foundRows);
    // 測れなかった番（台本が数を出す根だけ）: 割合の分母に入っていない番を並べて出す
    const meta = def.builder && JSON_SOURCES[def.builder] ? jsonMeta.get(JSON_SOURCES[def.builder]) : undefined;
    if (meta?.unmeasured != null) {
      lines.push(`- 測れなかった番（判断の記録に今の状況が無い・割合に入れていない）: ${meta.unmeasured}${meta.takeuchi_turns != null ? `/${meta.takeuchi_turns}番` : "番"}`);
      qd.push({ day, metric: `map:${def.metric}:unmeasured`, scope: "all", value: meta.unmeasured, n: meta.takeuchi_turns ?? null });
    }
    qd.push({ day, metric: `map:${def.metric}:value`, scope: "all", value, n, detail: { writer_select: def.writerSelect, built, count_version: countVersionOf(def.metric, { routeFullTurns: routeFullTurnsOn() }) } },
      { day, metric: `map:${def.metric}:sum_mismatch`, scope: "all", value: bad.length, n: nodes.length },
      // 2027-01-02 W1: 穴の数は動いていない行を数えない数（穴のまま・行だけを含む）。detail に行だけの穴と行の番号・前の数え方（行が1本あれば覆う）の数
      { day, metric: `map:${def.metric}:holes`, scope: "all", value: hs.length, n: ranked.length, detail: { idle_only: split.idleHoles.length, idle_rows: split.idleRows.slice(0, 40).map((x) => x.id), cover_holes: hsCover.length, idle_todo_days: IDLE_TODO_DAYS } },
      { day, metric: `map:${def.metric}:hold`, scope: "all", value: ranked.filter((r) => r.hold).length, n: ranked.length },
      ...ranked.slice(0, 5).map((r) => ({ day, metric: `map:${def.metric}:rank${r.rank}`, scope: "all", value: r.score, n: r.n, detail: { leaf: r.key, misses: r.misses, gain: r.gain, items: r.items, next: r.nextStep, hold: r.hold, hole: r.hole, idle_only: r.idleOnly ?? false, writer_select: def.writerSelect } })));
    if (built) qd.push({ day, metric: def.metric, scope: def.qdScope, value, n, detail: { writer_select: def.writerSelect, source: def.source } });
  }
  // 2026-12-24 作業員W1（台帳 #1591・統括役の決め 3・C 確かめ）: 見込みの物差し＝見張りの番（watch:match_7d）。夜の回に7日の一致を quality_daily に1行
  //   （流れの点検 forecast_judgeable が n を見る・自動の見込みの前の値）。読みは1回だけで突き合わせにも渡す（読むのは時刻と判定だけ）
  const watchOn = await forecastWatchTurnsOn(o.env ?? process.env).catch(() => false);
  let watchTurns: WatchTurnLite[] | null = null, watch7: { value: number | null; n: number } | null = null;
  if (watchOn && night) {
    try {
      watchTurns = await loadWatchTurnsLite(sb, now - WATCH_TURNS_READ_DAYS * 86_400_000);
      watch7 = watchRateOf(watchTurns, now - 7 * 86_400_000, now + 1);
      qd.push({ day, metric: WATCH_FORECAST_METRIC, scope: "all", value: watch7.value, n: watch7.n, detail: { window_days: 7, source: "line_watch_turns（判定のある番・テスト用の会話を除く）", decided: "12/24 統括役の決め 3（#1591）" } });
    } catch (e) { lines.push(`- 見張りの番を読めない（${e instanceof Error ? e.message : String(e)}）＝watch:match_7d の行と突き合わせは次の朝`); }
  }
  const fc = await forecastCheck(sb, items, { now, write: o.write, night, watchOn, watchTurns });
  const no = await loadUnforecastTop(sb);
  const withF = items.filter((i) => i.forecast_metric && !["dropped"].includes(i.stage));
  const noWhy = no.filter((x) => !String(x.forecast_basis ?? "").startsWith("見込みを付けない理由"));
  // 2026-12-24 W1（#1591・決め 3／4）: 見出しに PDCA の「C 確かめ」・細い物は別に数える（突き合わせ済みに入れない）・今の物差し
  lines.push(`### 見込みと実測の突き合わせ（C 確かめ）`,
    `- 見込みのある作業 ${withF.length}・本番に入って7日/14日の頃 ${fc.due}・突き合わせ済み ${fc.checked}（うち見込みの幅の中 ${fc.inBand}）・細い（n<MIN_N）で別に数える ${fc.thin}${fc.watchOn ? `・物差し＝見張りの番（watch:match_7d${watch7 ? `・7日 ${watch7.value ?? "—"}%・${watch7.n}番` : ""}）` : "・物差し＝core:conductor_aix（FORECAST_WATCH_TURNS が off）"}`, ...fc.lines,
    `- 見込みの無い大事な作業（P0/P1）${no.length}: 理由が書いてある ${no.length - noWhy.length}・理由も無い ${noWhy.length}${noWhy.length ? `（${noWhy.slice(0, 8).map((x) => `#${x.id}`).join("・")}）` : ""}`);
  fix.push(...fc.fix);
  qd.push({ day, metric: "forecast:items", scope: "all", value: withF.length, n: withF.length },
    { day, metric: "forecast:due", scope: "all", value: fc.due, n: withF.length },
    { day, metric: "forecast:checked", scope: "all", value: fc.checked, n: withF.length },
    { day, metric: "forecast:in_band", scope: "all", value: fc.checked ? Math.round((fc.inBand / fc.checked) * 1000) / 10 : null, n: fc.checked },
    { day, metric: "forecast:thin", scope: "all", value: fc.thin, n: withF.length, detail: { swept_today: fc.swept, watch_on: fc.watchOn } },
    { day, metric: "forecast:no_forecast_p01", scope: "all", value: no.length, n: no.length, detail: { ids: no.map((x) => x.id).slice(0, 50) } });
  return { lines, fix, qd, holes, weakLeaves, holeTrees };
}

export { MAP_ROOTS, rootOf, rankLeaves, sumMismatches, leavesOf, holesOf, covers };

/** 連携の地図の見張りの最新（cron_run_logs・cron_name=linkage-watch・ok の最新1行）。無ければ null */
export async function loadLinkageStatus(sb: SupabaseClient): Promise<LinkageStatus | null> {
  const { data } = await sb.from("cron_run_logs").select("started_at,result_json").eq("cron_name", "linkage-watch").eq("ok", true).order("started_at", { ascending: false }).limit(1);
  const r = (data?.[0] ?? null) as { started_at: string; result_json: { cut?: Array<{ id: string }>; off?: Array<{ id: string }>; unmeasured?: Array<{ id: string }> } | null } | null;
  if (!r?.result_json) return null;
  return { cut: new Set((r.result_json.cut ?? []).map((x) => x.id)), off: new Set((r.result_json.off ?? []).map((x) => x.id)), at: r.started_at,
    unmeasured: r.result_json.unmeasured ? new Set(r.result_json.unmeasured.map((x) => x.id)) : undefined };
}
/** 統括の学びの葉の印（conductor_lessons.is_current の leaf_keys を全部） */
export async function loadLessonLeafKeys(sb: SupabaseClient): Promise<string[]> {
  const { data } = await sb.from("conductor_lessons").select("leaf_keys").eq("is_current", true).limit(1000);
  return [...new Set(((data ?? []) as Array<{ leaf_keys: string[] | null }>).flatMap((r) => r.leaf_keys ?? []))];
}
/** 穴の葉が統括に届いているか（学び・材料の2つの道）。作業員N2 の台帳の conductor_reach に使う */
export async function holeReachOf(sb: SupabaseClient, holeKey: string, cache: { lessons?: string[]; linkage?: LinkageStatus | null } = {}) {
  cache.lessons ??= await loadLessonLeafKeys(sb);
  if (cache.linkage === undefined) cache.linkage = await loadLinkageStatus(sb);
  const def = rootOf(holeKey.split("/")[0]);
  return conductorReachOf(holeKey, cache.lessons, def?.rebaseFrom ?? [], cache.linkage);
}
