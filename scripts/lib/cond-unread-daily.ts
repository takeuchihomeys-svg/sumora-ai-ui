// scripts/lib/cond-unread-daily.ts — 毎朝の self-improve の1行「条件の読み残しの言い方 上位10と人数」（読むだけ＋quality_daily に1行・LLM なし）
// 2026-12-11 作業員F（統括役・竹内さん 12/11 昼「細部にこだわって強化する」）。純関数は app/lib/cond-unread.ts。
//   直近 N 日に更新された物件の客の行（列だけ・200行ずつ）に本番と同じ読みを当て、読めなかった言い方を型にまとめて数える。
//   quality_daily: metric=cond_unread_top・scope=all（value=読み残しのある人数・n=読んだ人数・detail.top=上位10）。
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSwitchStageCtx, runWithSwitchStage } from "../../app/lib/switch-stage";
import { condUnreadOf, unreadTop, condUnreadLine, type Unread, type UnreadRow } from "../../app/lib/cond-unread";

export const COND_UNREAD_METRIC = "cond_unread_top";
const COLS = "id, desired_area, floor_plan, other_requests, preferences, move_in_time, building_age, floor_area_min";

export async function runCondUnread(sb: SupabaseClient, o: { days?: number; write?: boolean; day?: string; nowMs?: number } = {}): Promise<{ line: string; top: ReturnType<typeof unreadTop>; people: number; scanned: number }> {
  const days = o.days ?? 7;
  const nowMs = o.nowMs ?? Date.now();
  const since = new Date(nowMs - days * 86_400_000).toISOString();
  // 本番と同じ段で読む（台本は入れ物の外＝env だけになるため・会話 id が無いので効くのは表の all と off）
  const ctx = await loadSwitchStageCtx(null);
  const rows: Unread[][] = [];
  for (let a = 0; a < 5000; a += 200) {
    const { data, error } = await sb.from("property_customers").select(COLS).gte("updated_at", since).order("updated_at", { ascending: false }).range(a, a + 199);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as UnreadRow[]) rows.push(runWithSwitchStage(ctx, () => condUnreadOf(r, new Date(nowMs).toISOString())));
    if (!data || data.length < 200) break;
  }
  const top = unreadTop(rows, 10);
  const people = rows.filter((u) => u.length).length;
  const line = condUnreadLine(top, people, rows.length, days);
  if (o.write && o.day) {
    const { error } = await sb.from("quality_daily").upsert({ day: o.day, metric: COND_UNREAD_METRIC, scope: "all", value: people, n: rows.length, source: "scripts/lib/cond-unread-daily.ts", detail: { days, top } }, { onConflict: "day,metric,scope" });
    if (error) return { line: `${line}（quality_daily に書けない: ${error.message.slice(0, 60)}）`, top, people, scanned: rows.length };
  }
  return { line, top, people, scanned: rows.length };
}
