// app/lib/quality-daily-server.ts — 見張りの判定が付いた時に、その日の返信の一致を quality_daily に足し直す（軽い読み・LLM なし・作業員N・2026-11-21・台帳 #473）
//
// 竹内さん 11/21「次の朝ではなく、そのまま連携することはできないのか」（統括役の頼み）。
//   line-watch-eval（毎日 JST 20:40）が判定を書いた後に、判定が動いた日（直近 days 日）の reply_match（竹内さんの番・全体）を数え直して入れ直す。
//   毎朝の1枚（scripts/self-improve.ts）と同じ数え方（verdict が same か same_meaning・竹内さんの番は verdict_detail.staff_writer）・同じ名前（metric=reply_match）。
//   AIX の最初の一手・伸びしろは読みが重いので入れない（毎朝の1枚が入れる）。
//   スイッチ QUALITY_DAILY_FROM_EVAL（2026-11-21 から既定 on・記録だけなので試験なし・統括役の決め。止める =off）。記録だけで、判定・返信・AIX は変えない。失敗しても見張りは止めない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { actualFirstMoveOf, handAggregate, handDailyRows, HAND_FROM_DAY, type HandAgg, type HandScope } from "./conductor-decision-hand";
import { YUMA_CONVERSATION_ID } from "./test-conversations";
import { readRowsUpTo } from "./read-all-rows";

type Env = Record<string, string | undefined>;
export const qualityDailyFromEvalOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => (env.QUALITY_DAILY_FROM_EVAL ?? "").trim().toLowerCase() !== "off"; // 2026-11-21 既定 on（記録だけ・統括役の決め）・止める =off

const jstDay = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const isMatch = (v: string) => v === "same" || v === "same_meaning";

/** 1日分の返信の一致（純関数） */
export function replyMatchOf(rows: ReadonlyArray<{ verdict: string; writer: string | null }>) {
  const r = (xs: ReadonlyArray<{ verdict: string }>) => ({ n: xs.length, value: xs.length ? Math.round((xs.filter((x) => isMatch(x.verdict)).length / xs.length) * 1000) / 10 : null });
  return { all: r(rows), takeuchi: r(rows.filter((x) => x.writer === "takeuchi")) };
}

export async function refreshReplyMatchDays(sb: SupabaseClient, days = 3, nowMs = Date.now()): Promise<number> {
  const rows: Array<Record<string, unknown>> = [];
  for (let k = 1; k <= days; k++) {
    const d = jstDay(nowMs - k * 86_400_000);
    const s0 = new Date(`${d}T00:00:00+09:00`).toISOString(), e0 = new Date(Date.parse(s0) + 86_400_000).toISOString();
    const { data, error } = await sb.from("line_watch_turns").select("verdict,writer:verdict_detail->>staff_writer").gte("customer_turn_at", s0).lt("customer_turn_at", e0).not("verdict", "is", null).neq("verdict", "na").limit(3000);
    if (error) throw new Error(error.message);
    const m = replyMatchOf((data ?? []) as Array<{ verdict: string; writer: string | null }>);
    for (const scope of ["all", "takeuchi"] as const) rows.push({ day: d, metric: "reply_match", scope, value: m[scope].value, n: m[scope].n, source: "line-watch-eval" });
  }
  const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
  if (error) throw new Error(error.message);
  return rows.length;
}

/**
 * 2026-12-25 作業員W2（台帳 #1720 完了の条件 ③「重点の一致・手の一致・予測の当たりの3つを quality_daily に毎日出す」の手の一致）:
 *   返信の一致と同じ時（見張りの判定の後）・同じ日（直近 days 日・今日は窓が閉じていない番があるので入れない）に、判断書（digest.cdv）とスタッフの最初の一手を突き合わせて
 *   conductor_decision:hand_cands／hand_pick（scope all・takeuchi・employee）を入れ直す。数え方は app/lib/conductor-decision-hand.ts（純関数）。
 *   読み: 見張りの判定の付いた番（na と未判定を除く・判断の id のある番・YUMA を除く）の本文なしの欄だけ（最初の文の時刻 staff_texts->0->>at・押した AIX・書き手・first_move）
 *   →その判断の id の cdv だけ（100件ずつ）。判断書の記録が始まる前の日（HAND_FROM_DAY より前）は読まない・書かない。
 *   止める: QUALITY_DAILY_FROM_EVAL=off（この表への足し直し全部）か CONDUCTOR_DECISION_RECORD=off（判断書の記録ごと）。記録だけ＝判定・返信・AIX は変えない。
 */
export type DecisionHandDay = { day: string; turns: number; agg: Record<HandScope, HandAgg> };
export async function loadDecisionHandDay(sb: SupabaseClient, day: string): Promise<DecisionHandDay> {
  const s0 = new Date(`${day}T00:00:00+09:00`).toISOString(), e0 = new Date(Date.parse(s0) + 86_400_000).toISOString();
  type W = { conversation_id: string; decision_id: string | null; brain_action: string | null; verdict: string | null; writer: string | null; fm: unknown; t0: string | null; staff_aix: unknown };
  const { data, error } = await readRowsUpTo<W>((from, to) => sb.from("line_watch_turns")
    .select("conversation_id, decision_id, brain_action, verdict, writer:verdict_detail->>staff_writer, fm:verdict_detail->first_move, t0:staff_texts->0->>at, staff_aix")
    .gte("customer_turn_at", s0).lt("customer_turn_at", e0).not("verdict", "is", null).neq("verdict", "na").not("decision_id", "is", null)
    .order("id").range(from, to) as unknown as PromiseLike<{ data: W[] | null; error: { message: string } | null }>, 5_000);
  if (error) throw new Error(error.message);
  const rows = data.filter((r) => r.conversation_id !== YUMA_CONVERSATION_ID && r.decision_id);
  const ids = [...new Set(rows.map((r) => r.decision_id as string))];
  const cdvOf = new Map<string, unknown>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data: ds, error: de } = await sb.from("brain_decision_logs").select("id, cdv:digest->cdv").in("id", ids.slice(i, i + 100)).limit(100);
    if (de) throw new Error(de.message);
    for (const d of (ds ?? []) as Array<{ id: string; cdv: unknown }>) cdvOf.set(d.id, d.cdv);
  }
  const turns = rows.map((r) => ({ writer: r.writer, actual: actualFirstMoveOf({ verdict: r.verdict, writer: r.writer, fm: r.fm, t0: r.t0, staff_aix: r.staff_aix, brain_action: r.brain_action }), cdv: cdvOf.get(r.decision_id as string) ?? null }));
  return { day, turns: turns.length, agg: handAggregate(turns) };
}
export async function refreshDecisionHandDays(sb: SupabaseClient, days = 3, nowMs = Date.now()): Promise<number> {
  const rows: Array<Record<string, unknown>> = [];
  for (let k = 1; k <= days; k++) {
    const d = jstDay(nowMs - k * 86_400_000);
    if (d < HAND_FROM_DAY) continue;
    const one = await loadDecisionHandDay(sb, d);
    rows.push(...handDailyRows(d, one.agg));
  }
  if (!rows.length) return 0;
  const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
  if (error) throw new Error(error.message);
  return rows.length;
}
