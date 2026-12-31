// scripts/lib/route-misread-all.ts — route:station_misread:all（「今どこ」の読み違いを全部の記録で）の材料を読む（読むだけ・LLM なし・DB の書き込みなし）
//
// 2026-12-28 作業員W1（台帳 #657・統括役 12/28 05時台「物差しは割らない・全部の記録は route:station_misread:all・窓と同じ関数・毎朝」）:
//   窓（audit-route-progress-takeuchi --days=21 の json・n 30 ほど）と同じ stationMisreadsOf に、竹内さんの全部の番（conductor_turn_vectors・7月〜・1,600 ほど）を通す。
//   行の作りは app/lib/route-station-misread.ts の misreadRowsOfTurns（純関数）。ここは読むだけ: 番・送付の床の AIX（見積・待ち合わせ・内覧調整）・内覧の予定。
//   夜の self-improve から1回（新しい cron は作らない）。読む量は 番 1,600・AIX 1,000・内覧 200 ほど（営業時間に回さない）
// 2026-12-28 作業員W1（#1971・物件ごとの段）: 同じ読みに 送った物件（sent_properties）・AIX の物件名・内覧の物件名と時刻・申込（deal_outcomes）を足し、
//   route:station_misread:property（駅と物件ごとの段の食い違い・app/lib/route-property-stages.ts）にも使う。番は1回だけ読む（2つの物差しで共有）。
//   内覧の表は customer_name を読まない（物件名・日・時刻・状態・作った時刻だけ）。
// 2026-12-28 作業員W2（#1963 A3・統括役 12/28 18時台の OK「本線（お客様の発言への一手）の率には混ぜず…鍵が無い行の数は1字も変わらないこと」）:
//   番は本線（鍵 actual.turn の無い行・正本 scripts/lib/turn-row-kind の splitTurnRows）だけを turns に入れる（鍵の欄は外す＝2つの物差しの入力は今と1字も同じ）。
//   追客・ほかの後の番（A3）は a3 に数だけ置く（読み違いと物件ごとの段の率には入れない・会話の読み足しも本線の会話だけ＝今と同じ）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { misreadRowsOfTurns, MISREAD_SENT_AIX, type MisreadRow, type SentAixRow, type TurnVectorRow, type ViewingRow } from "../../app/lib/route-station-misread";
import { STAGE_AIX, type AppliedRow, type SentPropertyRow, type StageAixRow, type StageViewingRow } from "../../app/lib/route-property-stages";
import { TURN_ROW_SELECT, a3CountsOf, splitTurnRows, withoutTurn, type A3Counts } from "./turn-row-kind";

async function pages<T>(q: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, cap = 50_000): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < cap; i += 1000) {
    const { data, error } = await q(i, i + 999);
    if (error) throw new Error(String((error as { message?: string }).message ?? error));
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** 全部の記録の材料（番は竹内さんの番・ほかは番のある会話だけ） */
export type RouteAllMaterial = {
  turns: TurnVectorRow[];
  aix: Array<SentAixRow & StageAixRow>;
  vis: Array<ViewingRow & StageViewingRow>;
  sent: SentPropertyRow[];
  applied: AppliedRow[];
  /** #1963 A3: 追客・ほかの後の竹内さんの番の数（turns には入れない） */
  a3: A3Counts;
};
/** 番の列（#1963 A3: 番の型も読む・本線だけ turns に残す） */
export const ROUTE_ALL_TURN_COLS: readonly string[] = ["conversation_id", "turn_at", "route_node", "route_branch", "act_kind", "aix_type", TURN_ROW_SELECT];
/** 読んだ番 → 本線の番（鍵の欄を外す・並びは元のまま）と A3 の数（純関数） */
export function routeAllTurnsOf(rows: ReadonlyArray<TurnVectorRow & { turn?: string | null }>): { turns: TurnVectorRow[]; a3: A3Counts } {
  const split = splitTurnRows(rows, (t) => t.turn);
  return { turns: split.main.map(withoutTurn), a3: a3CountsOf(split) };
}
/** 段・送付の床に使う AIX の種類（2つの一覧の和＝今は同じ3つ） */
const ALL_AIX: readonly string[] = [...new Set([...MISREAD_SENT_AIX, ...Object.keys(STAGE_AIX)])];
export async function loadRouteAllMaterial(sb: SupabaseClient): Promise<RouteAllMaterial> {
  type ReadTurn = TurnVectorRow & { turn?: string | null };
  const sel: string = ROUTE_ALL_TURN_COLS.join(", ");
  const read = await pages<ReadTurn>((a, b) => sb.from("conductor_turn_vectors").select(sel).eq("writer", "takeuchi").order("turn_at").range(a, b).overrideTypes<ReadTurn[], { merge: false }>());
  const { turns, a3 } = routeAllTurnsOf(read);
  const convs = [...new Set(turns.map((t) => t.conversation_id))];
  const m: RouteAllMaterial = { turns, aix: [], vis: [], sent: [], applied: [], a3 };
  for (let i = 0; i < convs.length; i += 60) {
    const ch = convs.slice(i, i + 60);
    m.aix.push(...await pages<SentAixRow & StageAixRow>((a, b) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at, property_names").in("conversation_id", ch).in("aix_type", [...ALL_AIX]).range(a, b)));
    m.vis.push(...await pages<ViewingRow & StageViewingRow>((a, b) => sb.from("viewing_history").select("conversation_id, scheduled_date, scheduled_time, status, created_at, property_name").in("conversation_id", ch).range(a, b)));
    m.sent.push(...await pages<SentPropertyRow>((a, b) => sb.from("sent_properties").select("conversation_id, property_name, sent_at").in("conversation_id", ch).range(a, b)));
    m.applied.push(...await pages<AppliedRow>((a, b) => sb.from("deal_outcomes").select("conversation_id, property_name, applied_at").in("conversation_id", ch).not("applied_at", "is", null).range(a, b)));
  }
  return m;
}

/** 竹内さんの全部の番を、窓と同じ MisreadRow にして返す */
export async function loadMisreadAllRows(sb: SupabaseClient): Promise<MisreadRow[]> {
  const m = await loadRouteAllMaterial(sb);
  return misreadRowsOfTurns(m.turns, m.aix, m.vis);
}
