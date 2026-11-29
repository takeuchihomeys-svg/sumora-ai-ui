// app/lib/viewing-sync-server.ts（サーバー専用・画面から import しない）— 会話ごとの内覧の記録の計画（台帳 #883・書かない）
// 2026-11-29 作業員A: 会話で決まった内覧は customer-state の読み（viewing_history を空にした upcomingViewing）をそのまま使い、
//   今の viewings の行と並べて planViewingSync で「作る・時刻を直す・重なりを消す」を出す。ここは読むだけ（書く道は VIEWING_SYNC の on の後）
import { supabase } from "@/app/lib/supabase-server";
import { loadCustomerStateInput } from "@/app/lib/customer-state-server";
import { resolveCustomerState } from "@/app/lib/customer-state";
import { isPostApplyStatus } from "@/app/lib/llm-alt-provider";
import { planViewingSync, type ConvViewing, type ViewingRow, type ViewingSyncAction } from "@/app/lib/viewing-sync";

export async function planViewingSyncFor(conversationId: string, nowMs = Date.now()): Promise<{ conv: ConvViewing | null; rows: ViewingRow[]; plan: ViewingSyncAction[]; postApply: boolean } | null> {
  const input = await loadCustomerStateInput(conversationId, { now: nowMs });
  if (!input) return null;
  const postApply = !!input.isPostApply || isPostApplyStatus(input.status);
  // viewing_history を空にして通す＝会話（待ち合わせ場所の AIX・お客様の了承・スタッフの待ち合わせの文）だけから読んだ内覧
  const st = resolveCustomerState({ ...input, viewingHistory: [] });
  const u = st.upcomingViewing;
  const conv: ConvViewing | null = u ? { ymd: u.ymd, time: u.time, source: u.source } : null;
  const { data, error } = await supabase.from("viewings").select("id, viewing_date, viewing_time, status, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(`viewings: ${error.message}`);
  const rows = (data ?? []) as ViewingRow[];
  const todayYmd = new Date(nowMs + 9 * 3600e3).toISOString().slice(0, 10);
  return { conv, rows, plan: planViewingSync({ conv, rows, postApply, todayYmd }), postApply };
}
