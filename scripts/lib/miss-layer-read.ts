// scripts/lib/miss-layer-read.ts — 外れの層（台帳 #2217）の材料を DB から読む（読むだけ・LLM なし・DB に書かない・本文の列は読まない）
//
// 2027-01-01 作業員W1: 本番の番は reply_match_28d と同じ絞り（scripts/audit-reply-match-tree と同じ: 竹内さん本人・判定あり・na を外す・試しの会話を外す）。
//   28日の竹内さん本人の番は60行ほど＝軽い読み（統括役 01/01「9〜22時は本番の 57番の軽い読みだけ」）。同じ関数を朝の木の出所（audit-reply-match-tree）からも呼べる形。
//   読む列: 見張りの番の時刻・判定の欄（reason・uncertain・facts の種類の字・スタッフの AIX）・ブレインの入力の塊の名と字数（materials.brain.blocks）・判断の記録の digest・
//   押した AIX（種類と時刻）・表の行（駅・場面・お客様の通・一手の種類・AIX の種類・向き・番の型）・今の木の節（鍵・段・一手・親・数）。
//   顧客の文・下書き・スタッフの文・later_texts・埋め込み・situation は読まない。事実は種類の字（money／datetime／property／name）だけ。
//   表の行（conductor_turn_vectors）は本線の番だけ（scripts/lib/turn-row-kind の splitTurnRows・木を組む所と同じ）
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRowsResult } from "./fetch-all-rows";
import { isTestConversation } from "../../app/lib/test-conversations";
import type { MissLayerMark } from "../../app/lib/miss-layer";
import type { DecisionRow, PressRow } from "./aix-miss-watch";
import { prodMissLayerOf, prodTreeOf, type ProdTableRow, type ProdTree, type ProdWatchRow, type TreeNodeLite } from "./miss-layer-prod";
import { TURN_ROW_SELECT, splitTurnRows } from "./turn-row-kind";

const D = 86_400_000;
const chunks = <T,>(xs: readonly T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; };
const kindsOf = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter((x) => /^[a-z_]{2,20}$/.test(x)) : []);

/** 見張りの番の列（判定の欄だけ・本文は読まない） */
export const MISS_LAYER_WATCH_SELECT = "id, conversation_id, customer_turn_at, customer_last_at, brain_at, brain_analyzed_msg_ts, staff_first_at, staff_aix, decision_id, verdict, reason:verdict_detail->>reason, uncertain:verdict_detail->>uncertain, fact_staff:verdict_detail->facts->staffOnly, fact_conflict:verdict_detail->facts->conflict, missing_acts:verdict_detail->missing_acts, extra_acts:verdict_detail->extra_acts, blocks:materials->brain->blocks";
type WatchRaw = Omit<ProdWatchRow, "uncertain" | "factKinds"> & { uncertain: string | null; fact_staff: unknown; fact_conflict: unknown };
/** 表の行の列（木を組む所と同じ列の一部＋番の型） */
export const MISS_LAYER_TABLE_SELECT = `conversation_id, turn_at, route_node, scene, customer_kind, act_kind, aix_type, direction, writer, ${TURN_ROW_SELECT}`;
type TableRaw = { conversation_id: string | null; turn_at: string | null; route_node: string | null; scene: string | null; customer_kind: string | null; act_kind: string | null; aix_type: string | null; direction: string | null; writer: string | null; turn?: unknown };

export type ReadCount = { watch: number; test: number; decisions: number; presses: number; tableRows: number; treeNodes: number };

/** 見張りの番（窓の中・竹内さん本人・判定あり・na を外す・試しの会話を外す） */
export async function readMissLayerWatch(sb: SupabaseClient, fromIso: string, toIso: string): Promise<{ rows: ProdWatchRow[]; test: number }> {
  const { data, error } = await fetchAllRowsResult<WatchRaw>((f, t) => sb.from("line_watch_turns").select(MISS_LAYER_WATCH_SELECT)
    .eq("verdict_detail->>staff_writer", "takeuchi").not("verdict", "is", null).neq("verdict", "na")
    .gte("customer_turn_at", fromIso).lt("customer_turn_at", toIso).order("id").range(f, t) as never, { max: 5_000, label: "line_watch_turns（外れの層）" });
  if (error) throw new Error(`line_watch_turns: ${error.message}`);
  const raw = data ?? [];
  const rows = raw.filter((r) => !isTestConversation(r.conversation_id)).map((r): ProdWatchRow => ({
    ...r, uncertain: r.uncertain === "true", factKinds: [...new Set([...kindsOf(r.fact_staff), ...kindsOf(r.fact_conflict)])],
  }));
  return { rows, test: raw.length - rows.length };
}

/** 判断の記録（digest だけ）・押した AIX（前の14日〜後の2時間） */
export async function readMissLayerDecisions(sb: SupabaseClient, ids: readonly string[]): Promise<Map<string, DecisionRow>> {
  const out = new Map<string, DecisionRow>();
  for (const ch of chunks([...new Set(ids.filter(Boolean))], 100)) {
    const { data, error } = await fetchAllRowsResult<DecisionRow>((f, t) => sb.from("brain_decision_logs").select("id, digest, suggested_next_steps").in("id", ch).order("id").range(f, t) as never, { max: 1_000, label: "brain_decision_logs（外れの層）" });
    if (error) throw new Error(`brain_decision_logs: ${error.message}`);
    for (const d of data ?? []) out.set(d.id, d);
  }
  return out;
}
export async function readMissLayerPresses(sb: SupabaseClient, convs: readonly string[], sinceIso: string, untilIso: string): Promise<PressRow[]> {
  const out: PressRow[] = [];
  for (const ch of chunks([...new Set(convs.filter(Boolean))], 60)) {
    const { data, error } = await fetchAllRowsResult<PressRow>((f, t) => sb.from("aix_usage_logs").select("conversation_id, aix_type, check_pattern, created_at").in("conversation_id", ch)
      .gte("created_at", sinceIso).lt("created_at", untilIso).order("id").range(f, t) as never, { max: 20_000, label: "aix_usage_logs（外れの層）" });
    if (error) throw new Error(`aix_usage_logs: ${error.message}`);
    out.push(...(data ?? []));
  }
  return out;
}
/** 表の行（本線の番だけ・会話の頭8字 → 行）。会話の id は頭8字にしてから持つ */
export async function readMissLayerTable(sb: SupabaseClient, convs: readonly string[], sinceIso: string, untilIso: string): Promise<{ byConv: Map<string, ProdTableRow[]>; rows: number; split: Record<string, number> }> {
  const raw: TableRaw[] = [];
  for (const ch of chunks([...new Set(convs.filter(Boolean))], 60)) {
    const { data, error } = await fetchAllRowsResult<TableRaw>((f, t) => sb.from("conductor_turn_vectors").select(MISS_LAYER_TABLE_SELECT).in("conversation_id", ch)
      .gte("turn_at", sinceIso).lt("turn_at", untilIso).order("turn_at").range(f, t) as never, { max: 20_000, label: "conductor_turn_vectors（外れの層）" });
    if (error) throw new Error(`conductor_turn_vectors: ${error.message}`);
    raw.push(...(data ?? []));
  }
  const own = raw.filter((r) => !r.writer || r.writer === "takeuchi");
  const sp = splitTurnRows(own, (r) => r.turn);
  const byConv = new Map<string, ProdTableRow[]>();
  for (const r of sp.main) {
    const atMs = Date.parse(String(r.turn_at ?? ""));
    if (!Number.isFinite(atMs)) continue;
    const conv8 = String(r.conversation_id ?? "").slice(0, 8);
    const row: ProdTableRow = { conv8, atMs, station: r.route_node, scene: r.scene, ck: r.customer_kind, actKind: r.act_kind, aixType: r.aix_type, direction: r.direction };
    const xs = byConv.get(conv8); if (xs) xs.push(row); else byConv.set(conv8, [row]);
  }
  return { byConv, rows: raw.length, split: { main: sp.main.length, followup: sp.followup.length, after_other: sp.after_other.length, unknown: sp.unknown.length } };
}
/** 今の木（本線の枝・竹内さんの番） */
export async function readMissLayerTree(sb: SupabaseClient): Promise<{ tree: ProdTree | null; nodes: number; day: string | null }> {
  type N = TreeNodeLite & { day: string };
  const { data, error } = await fetchAllRowsResult<N>((f, t) => sb.from("map_tree_nodes").select("key, depth, act, parent, n, convs, day").eq("is_current", true).eq("origin", "takeuchi").eq("branch", "reply").order("key").range(f, t) as never, { max: 10_000, label: "map_tree_nodes（外れの層）" });
  if (error) throw new Error(`map_tree_nodes: ${error.message}`);
  const xs = data ?? [];
  return { tree: xs.length ? prodTreeOf(xs) : null, nodes: xs.length, day: xs.length ? xs.map((x) => x.day).sort().slice(-1)[0] : null };
}

/** 本番の番の印（読む＋付ける）。朝の木の出所からも呼べる（id → 印） */
export async function readProdMissLayers(sb: SupabaseClient, o: { fromIso: string; toIso: string; withTable?: boolean; withTree?: boolean; tree?: { tree: ProdTree | null; nodes: number; day: string | null } | null }): Promise<{ marks: Array<{ id: number; conv: string; at: string; mark: MissLayerMark }>; read: ReadCount; tableSplit: Record<string, number> | null; treeDay: string | null }> {
  const w = await readMissLayerWatch(sb, o.fromIso, o.toIso);
  const convs = w.rows.map((r) => String(r.conversation_id ?? ""));
  const ds = await readMissLayerDecisions(sb, w.rows.map((r) => String(r.decision_id ?? "")));
  const minMs = Math.min(...w.rows.map((r) => Date.parse(r.customer_turn_at)).filter(Number.isFinite), Date.parse(o.fromIso));
  const maxMs = Math.max(...w.rows.map((r) => Date.parse(r.customer_turn_at)).filter(Number.isFinite), Date.parse(o.fromIso));
  const presses = w.rows.length ? await readMissLayerPresses(sb, convs, new Date(minMs - 14 * D).toISOString(), new Date(maxMs + 3 * 3_600_000).toISOString()) : [];
  const tb = (o.withTable ?? true) && w.rows.length ? await readMissLayerTable(sb, convs, new Date(minMs - D).toISOString(), new Date(maxMs + D).toISOString()) : null;
  const tr = o.tree !== undefined ? o.tree : (o.withTree ?? true) ? await readMissLayerTree(sb) : null;
  const byConv = new Map<string, PressRow[]>();
  for (const p of presses) { const xs = byConv.get(p.conversation_id); if (xs) xs.push(p); else byConv.set(p.conversation_id, [p]); }
  const marks = w.rows.map((r) => ({
    id: Number(r.id), conv: String(r.conversation_id ?? "").slice(0, 8), at: r.customer_turn_at,
    mark: prodMissLayerOf(r, r.decision_id ? ds.get(r.decision_id) ?? null : null, byConv.get(String(r.conversation_id ?? "")) ?? [], { table: tb?.byConv ?? null, tree: tr?.tree ?? null }),
  }));
  return { marks, read: { watch: w.rows.length, test: w.test, decisions: ds.size, presses: presses.length, tableRows: tb?.rows ?? 0, treeNodes: tr?.nodes ?? 0 }, tableSplit: tb?.split ?? null, treeDay: tr?.day ?? null };
}
