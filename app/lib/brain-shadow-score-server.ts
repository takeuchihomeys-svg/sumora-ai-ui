// app/lib/brain-shadow-score-server.ts — 影の比べの採点（毎朝・LLM なし・2026-12-06 作業員A）
//   shadow_brain_runs の未採点の行を、同じ番の line_watch_turns（会話 id＋ブレインが見たお客様の最後の通の時刻で結ぶ）の実際の一手と比べる。
//   番の窓が閉じた（evaluated_at がある）行だけ採点。3日たっても番が見つからない・閉じない行は unknown で閉じる。申込以降（verdict=out_of_scope・または番の時点の申込の記録＝見張りと同じ postApplyAtTurn・12/11 作業員D）は unknown。
//   決まり（符号・当たり・数の線）は brain-shadow.ts の1か所
import { supabase } from "@/app/lib/supabase-server";
import { shadowTurnPostApply } from "@/app/lib/brain-shadow-scope";
import { loadPostApplyTimelines } from "@/app/lib/line-watch-eval-server";
import type { PostApplyTimeline } from "@/app/lib/line-watch-scope";
import { staffActionsOf, shadowScoreOf, shadowVerdictOf, shadowMorningLine, shadowOpenaiMorningLine, SHADOW_OA_RED_DAYS, type ShadowVerdict } from "@/app/lib/brain-shadow";
import { stagedOn, STAGE_OFF, loadSwitchStageCtx, runWithSwitchStage } from "@/app/lib/switch-stage";

type RunRow = { id: number; created_at: string; conversation_id: string; analyzed_msg_ts: string | null; switch_name: string; marked: boolean; differs: boolean | null;
  off_action: string | null; off_reply_mode: string | null; off_check_pattern: string | null; on_action: string | null; on_reply_mode: string | null; on_check_pattern: string | null };
type TurnRow = { conversation_id: string; brain_analyzed_msg_ts: string | null; customer_last_at: string | null; staff_aix: unknown; staff_texts: unknown; verdict: string | null; evaluated_at: string | null; conv_status: string | null };

// 2026-12-25 作業員W1（台帳 #1592）: SHADOW_SCORE_REPLY_ON（既定 off）＝on が返信の行（on_action が空・on_reply_mode はある）も採点の列に入れる（error の行は入れない）。
//   off は今と同じ列（on_action がある行だけ＝on＝返信 の違った行は採点されない・近づいた向きが数えに出ない）。前と後の数は scripts/audit-shadow-split.ts
export const shadowScoreReplyOn = () => stagedOn("SHADOW_SCORE_REPLY_ON", process.env, STAGE_OFF);

export async function scoreShadowRuns(opt: { nowMs?: number; limit?: number; replyOn?: boolean } = {}): Promise<{ scored: number; waiting: number; verdicts: ShadowVerdict[]; lines: string[] }> {
  const nowMs = opt.nowMs ?? Date.now();
  const replyOn = opt.replyOn ?? runWithSwitchStage(await loadSwitchStageCtx(null), () => shadowScoreReplyOn());
  const q0 = supabase.from("shadow_brain_runs").select("id, created_at, conversation_id, analyzed_msg_ts, switch_name, marked, differs, off_action, off_reply_mode, off_check_pattern, on_action, on_reply_mode, on_check_pattern")
    .is("scored_at", null).eq("marked", true);
  const { data: runs } = await (replyOn ? q0.is("error", null).or("on_action.not.is.null,on_reply_mode.not.is.null") : q0.not("on_action", "is", null)).order("created_at", { ascending: true }).limit(opt.limit ?? 300);
  const rs = (runs ?? []) as RunRow[];
  let scored = 0, waiting = 0;
  // 2026-12-11 作業員D（統括役の頼み）: verdict が na の申込以降の番も外す。会話ごとの申込の記録（押下・本人確認書類・戻し）は見張りと同じ読み（読めなければ out_of_scope の印だけ）
  const timelines: Map<string, PostApplyTimeline> = await loadPostApplyTimelines(supabase, [...new Set(rs.map((r) => r.conversation_id))]).catch(() => new Map());
  for (const r of rs) {
    let turn: TurnRow | null = null;
    if (r.analyzed_msg_ts) {
      const { data } = await supabase.from("line_watch_turns").select("conversation_id, brain_analyzed_msg_ts, customer_last_at, staff_aix, staff_texts, verdict, evaluated_at, conv_status")
        .eq("conversation_id", r.conversation_id).or(`brain_analyzed_msg_ts.eq.${r.analyzed_msg_ts},customer_last_at.eq.${r.analyzed_msg_ts}`).limit(1);
      turn = ((data ?? []) as TurnRow[])[0] ?? null;
    }
    // 2026-12-25 作業員W1（#1592）: 採点1行の決まりは brain-shadow.ts の shadowScoreOf（3日・窓・申込以降・符号・当たりは前と同じ）
    const o = shadowScoreOf(r, turn ? { evaluated: !!turn.evaluated_at, staff: staffActionsOf(turn.staff_aix, turn.staff_texts), postApply: shadowTurnPostApply(turn, timelines.get(r.conversation_id) ?? null) } : null, nowMs);
    if (!o) { waiting++; continue; }
    await supabase.from("shadow_brain_runs").update({ staff_actions: o.staff, off_hit: o.offHit, on_hit: o.onHit, outcome: o.outcome, scored_at: new Date(nowMs).toISOString() }).eq("id", r.id);
    scored++;
  }
  const since = new Date(nowMs - 7 * 86_400_000).toISOString();
  const { data: wk } = await supabase.from("shadow_brain_runs").select("switch_name, differs, outcome, created_at, provider, on_marks").gte("created_at", since).eq("marked", true).is("error", null).limit(5000);
  const verdicts = shadowVerdictOf((wk ?? []) as Array<{ switch_name: string; differs: boolean | null; outcome: string | null; created_at: string; provider: string | null; on_marks: unknown }>, nowMs);
  // 2026-12-06 21時台 作業員A（BRAIN_SHADOW_PROVIDER）: 朝の段上げの1枚の行（DeepSeek の段上げの候補は「Claude の確かめ待ち」を出す・L2 が lines を貼る）
  const { data: tgc } = await supabase.from("shadow_targets").select("switch_name, claude_check");
  const checkOf = new Map(((tgc ?? []) as Array<{ switch_name: string; claude_check: string | null }>).map((t) => [t.switch_name, t.claude_check]));
  const lines = verdicts.map((v) => shadowMorningLine(v, checkOf.get(v.switch_name) ?? null));
  // 2027-01-01 作業員W1（台帳 #2185・統括役 01/01 1時台「見送りの数を朝の1行に出す・作った数が 0 になれば赤」）: OpenAI の対の1行（直近2日の provider=openai の行の error だけ読む・軽い）。
  //   スイッチが off で行も無い時は1行も足さない（朝の1枚は今と同じ）。スイッチは入れ物の外の表の段（会話なし＝all の時だけ on と読む）
  const oaOn = runWithSwitchStage(await loadSwitchStageCtx(null), () => stagedOn("BRAIN_SHADOW_OPENAI_STAGE_UP", process.env, STAGE_OFF));
  const { data: oaRows } = await supabase.from("shadow_brain_runs").select("created_at, error").eq("provider", "openai").gte("created_at", new Date(nowMs - SHADOW_OA_RED_DAYS * 86_400_000).toISOString()).limit(500); // 2日で多くて数十行（上限 $2・対1つ約 $0.2）＝1,000行切れの関所の外
  const oaLine = shadowOpenaiMorningLine((oaRows ?? []) as Array<{ created_at: string; error: string | null }>, nowMs, { on: oaOn });
  if (oaLine) lines.push(oaLine);
  console.log(JSON.stringify({ tag: "brain-shadow:score", scored, waiting, verdicts }));
  return { scored, waiting, verdicts, lines };
}
