// app/lib/brain-shadow-scope.ts — 影の比べの採点で、番が申込以降かを決める（純関数・2026-12-11 作業員D・統括役の頼み）
//   前は line_watch_turns.verdict === "out_of_scope" の時だけ申込以降として外していた。verdict が "na"（判定なし）の申込以降の番が
//   そのまま数えられていた（C の調べ: 申込完了の後の相談の番 2つ・12/09 02:22Z と 02:32Z）。
//   新しい判定は作らず、見張りと同じ postApplyAtTurn（下書きの関所 resolvePostApply と同じ線: 番の控えの status・番より前の申込へ押下・本人確認書類）で見る。
import { postApplyAtTurn, type PostApplyTimeline } from "./line-watch-scope";

export type ShadowScopeTurn = { verdict: string | null; conv_status?: string | null; customer_last_at: string | null; brain_analyzed_msg_ts: string | null };

/** 影の比べの番が申込以降か（out_of_scope の印・または番の時点の申込の記録） */
export function shadowTurnPostApply(turn: ShadowScopeTurn | null | undefined, timeline: PostApplyTimeline | null | undefined): boolean {
  if (!turn) return false;
  if (turn.verdict === "out_of_scope") return true;
  const at = turn.customer_last_at ?? turn.brain_analyzed_msg_ts;
  if (!at) return false;
  return postApplyAtTurn(turn.conv_status ?? null, timeline ?? null, at).postApply;
}
