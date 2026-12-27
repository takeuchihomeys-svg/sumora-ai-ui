// scripts/lib/route-misread-all.ts — route:station_misread:all（「今どこ」の読み違いを全部の記録で）の材料を読む（読むだけ・LLM なし・DB の書き込みなし）
//
// 2026-12-28 作業員W1（台帳 #657・統括役 12/28 05時台「物差しは割らない・全部の記録は route:station_misread:all・窓と同じ関数・毎朝」）:
//   窓（audit-route-progress-takeuchi --days=21 の json・n 30 ほど）と同じ stationMisreadsOf に、竹内さんの全部の番（conductor_turn_vectors・7月〜・1,600 ほど）を通す。
//   行の作りは app/lib/route-station-misread.ts の misreadRowsOfTurns（純関数）。ここは読むだけ: 番・送付の床の AIX（見積・待ち合わせ・内覧調整）・内覧の予定。
//   夜の self-improve から1回（新しい cron は作らない）。読む量は 番 1,600・AIX 1,000・内覧 200 ほど（営業時間に回さない）
import type { SupabaseClient } from "@supabase/supabase-js";
import { misreadRowsOfTurns, MISREAD_SENT_AIX, type MisreadRow, type SentAixRow, type TurnVectorRow, type ViewingRow } from "../../app/lib/route-station-misread";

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

/** 竹内さんの全部の番を、窓と同じ MisreadRow にして返す */
export async function loadMisreadAllRows(sb: SupabaseClient): Promise<MisreadRow[]> {
  const turns = await pages<TurnVectorRow>((a, b) => sb.from("conductor_turn_vectors").select("conversation_id, turn_at, route_node, route_branch, act_kind, aix_type").eq("writer", "takeuchi").order("turn_at").range(a, b));
  const convs = [...new Set(turns.map((t) => t.conversation_id))];
  const aix: SentAixRow[] = [], vis: ViewingRow[] = [];
  for (let i = 0; i < convs.length; i += 60) {
    const ch = convs.slice(i, i + 60);
    aix.push(...await pages<SentAixRow>((a, b) => sb.from("aix_usage_logs").select("conversation_id, aix_type, created_at").in("conversation_id", ch).in("aix_type", [...MISREAD_SENT_AIX]).range(a, b)));
    vis.push(...await pages<ViewingRow>((a, b) => sb.from("viewing_history").select("conversation_id, scheduled_date, status, created_at").in("conversation_id", ch).range(a, b)));
  }
  return misreadRowsOfTurns(turns, aix, vis);
}
