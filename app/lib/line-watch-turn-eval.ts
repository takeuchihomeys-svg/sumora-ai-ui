// app/lib/line-watch-turn-eval.ts
// 見張り 2段目の「番1行の判定」（純関数・DB も fetch も LLM も持たない）。
//   毎晩の cron（line-watch-eval-server.evaluateLineWatchTurns）と、過去の番の埋め戻し（line-watch-backfill・scripts/line-watch-backfill.ts）が
//   同じ関数を通す（二重に作らない・2026-10-08 竹内さんの決定 10/08 の1「見張りの判定を過去1〜3ヶ月分埋める」）。
//   中身は 2026-10-08 まで evaluateLineWatchTurns の中にあった処理をそのまま移した物（並び・規則は1文字も変えていない）。
import { staffWriterOfBurst, staffWriterSplitEnabled, watchWriterDeviceFirstOn, deviceWriterOfWindow, type DeviceWriterMsg } from "./staff-writer";
import { staffWindowOf, judgeTurn, cleanDraft, pickJudgeDraft, JUDGE_VERSION, type WindowMsg, type WindowPress, type Judgement, type StaffWindow, type JudgeDraftSrc } from "./line-watch-judge";
import { resolveAckTopicScope, outOfTopicActs } from "./ack-topic-scope";
import { sceneKeyOf, type SceneKey } from "./line-watch-turn";
import { watchAixMappingEnabled } from "./aix-should-be";
import { postApplyAtTurn, watchPostApplyScopeEnabled, type PostApplyTimeline } from "./line-watch-scope";
import { watchAixRecordV2On, toAixRecords, staffAixState, type AixLogRow } from "./aix-record";
import { watchFirstMoveOn, firstMoveOf } from "./watch-first-move";

const P = (s: string) => Date.parse(s);
/** 2026-10-13 v7「手打ちでも AIX の番」の判定を使うか（既定 on・戻す LINE_WATCH_STAFF_FACT=off） */
export function staffFactJudgeEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return (env.LINE_WATCH_STAFF_FACT ?? "").trim().toLowerCase() !== "off";
}

/** 判定に要る line_watch_turns の列（1段目の控え） */
export type WatchTurnInput = {
  conversation_id: string; customer_turn_at: string; conv_status: string | null;
  draft_last: string | null; draft_last_at: string | null; draft_first: string | null; draft_first_at: string | null; draft_versions: number | null; draft_sentinel: string | null;
  brain_action: string | null; brain_reply_mode: string | null; brain_versions: number | null; tpo_label: string | null;
};
export type WatchDecision = { id: string; created_at: string; analyzed_msg_ts: string | null; intent: string | null };
export type WatchTurnEval = {
  judgement: Judgement;
  scene: SceneKey;
  window: StaffWindow;
  draftSrc: JudgeDraftSrc;
  decision: WatchDecision | null;
  /** 2026-11-11 番の時点で申込以降か（影の関所 shadow-auto-gate が使う） */
  postApply: boolean;
  /** line_watch_turns の2段目の列（evaluated_at・judge_version を含む） */
  patch: Record<string, unknown>;
};

/**
 * 番1つの判定と、書く列。msgs・presses・decisions はその会話の物（番より前が入っていてよい・古い順）。
 *   msgs は番の4日前から（お礼・了承の番の読むべき範囲を決めるため）。intentFallback は decision の intent が無い時だけ場面に使う（埋め戻し用・cron は渡さない）
 */
export function evalWatchTurn(t: WatchTurnInput, ctx: {
  msgs: ReadonlyArray<WindowMsg>; presses: ReadonlyArray<WindowPress>; decisions: ReadonlyArray<WatchDecision>; nowMs: number;
  hasVersionCol?: boolean; intentFallback?: string | null;
  /**
   * 2026-10-20: 会話の申込の記録（時刻つき）。渡すと番の時点で resolvePostApply（下書きの関所と同じ線）を当て、申込以降なら対象外にする。
   *   渡さない（埋め戻し・画面の仮の判定）・LINE_WATCH_POSTAPPLY_SCOPE=off は今まで通り conv_status だけ
   */
  postApplyTimeline?: PostApplyTimeline | null;
  /** 2026-11-13 WATCH_AIX_RECORD_V2: 送った LINE のメッセージ id → 書き手（messages.staff_writer）。押した人の欄に使う */
  writerOf?: (lineMessageId: string) => { writer: string | null; basis?: string | null } | null;
}): WatchTurnEval {
  const { nowMs } = ctx;
  const w = staffWindowOf({ customerTurnAt: t.customer_turn_at, msgs: ctx.msgs, presses: ctx.presses, nowMs });
  const pa = ctx.postApplyTimeline && watchPostApplyScopeEnabled() ? postApplyAtTurn(t.conv_status, ctx.postApplyTimeline, w.customerLastAt) : null;
  const postApply = pa?.postApply === true;
  // 2026-10-07 uran.: お礼・了承の番で下書きが読むべき範囲の外の行為を書いたか（下書きの欄が __SHOWN__ の時は最初の下書き）
  const upto = ctx.msgs.filter((m) => P(m.created_at) <= P(w.customerLastAt));
  // この番のお客様の発言（見張りの場面・M4 の物差しが使う）
  const customerText = ctx.msgs.filter((m) => m.sender === "customer" && P(m.created_at) >= P(t.customer_turn_at) - 1000 && P(m.created_at) <= P(w.customerLastAt) + 1000).map((m) => m.text ?? "").join("\n");
  // 2026-10-07: 下書きの欄が __SHOWN__（画面が表示した印）の番は draft_first で比べる（旧は返信の番の 39% を「印だけ」の na にしていた）
  const pick = pickJudgeDraft({ ...t, customer_last_at: w.customerLastAt });
  // 読むべき範囲の外の行為は前と同じく draft_first まで見る（uran. の見張り・スタッフが返さなかった番の数え方は変えない）
  const topicOut = outOfTopicActs(cleanDraft(t.draft_last).text ?? cleanDraft(t.draft_first).text, resolveAckTopicScope(upto));
  // 2026-10-08 返事を書いた人（直した所の表記→無ければ送った文全体の「確か」だけ）。STAFF_WRITER_SPLIT=off で渡さない
  // 2026-11-23 作業員A（WATCH_WRITER_DEVICE_FIRST=on の時だけ・既定 off）: 端末の記録（messages.staff_writer）で番の送信が全部同じ書き手なら、そちらを先に
  //   （AIX の文は竹内さんの表記で作るので、癖だけでは従業員の AIX の番も竹内さんと読む・60日の AIX の番 193 のうち 93 が端末では従業員）
  const deviceWriter = staffWriterSplitEnabled() && watchWriterDeviceFirstOn() ? deviceWriterOfWindow(ctx.msgs as ReadonlyArray<DeviceWriterMsg>, w.customerLastAt, w.endAt) : null;
  const staffWriter = staffWriterSplitEnabled() ? (deviceWriter ?? staffWriterOfBurst(cleanDraft(pick.draft).text, w.texts.filter((x) => x.burst).map((x) => x.text).join("\n"))) : null;
  const j = judgeTurn({
    customerText, // 2026-11-11 M4（物差し）: 内覧の当日の段取りの番か
    draft: pick.draft, sentinel: t.draft_sentinel, brainAction: t.brain_action, brainReplyMode: t.brain_reply_mode,
    convStatus: t.conv_status, hasBrain: (t.brain_versions ?? 0) > 0, window: w, outOfTopicActs: topicOut, staffWriter,
    // 2026-10-13 v7「手打ちでも AIX の番」: 引用の照合は番の最後のお客様の発言までの会話（msgs は番の4日前から）。戻す: LINE_WATCH_STAFF_FACT=off
    staffFactGround: staffFactJudgeEnabled() ? upto.map((m) => m.text ?? "").join("\n") : null,
    postApply,
    // 2026-10-23 v8: 手打ち・押し間違いを本来の AIX に当てはめて採点（aix-should-be）。戻す: LINE_WATCH_AIX_MAPPING=off
    aixMapping: watchAixMappingEnabled(),
  });
  if (postApply && pa?.reason && pa.reason !== "status") j.detail.post_apply_reason = pa.reason;
  if (topicOut.length && !j.detail.out_of_topic_acts) j.detail.out_of_topic_acts = topicOut;
  j.detail.draft_src = pick.src;
  // 2026-12-16 W2（統括役の決め・KB 1c850ca2・WATCH_FIRST_MOVE 既定 off・記録だけ）: 今の数え方は残し、この番の最初の一手で数える欄を並べる（watch-first-move.ts）
  if (watchFirstMoveOn()) j.detail.first_move = firstMoveOf(w, t.brain_action);
  // 2026-11-13 作業員1（WATCH_AIX_RECORD_V2=on）: staff_aix が空の理由（押した／AIX 無し／次の番の一手／まだ窓が開いている）
  if (watchAixRecordV2On()) j.detail.staff_aix_state = staffAixState({ windowPresses: w.presses.length, closed: w.closed, customerLastAt: w.customerLastAt, endAt: w.endAt, allPresses: ctx.presses });
  const until = P(w.staffFirstAt ?? w.endAt);
  const dec = ctx.decisions.filter((d) => {
    const inTurn = d.analyzed_msg_ts ? P(d.analyzed_msg_ts) >= P(t.customer_turn_at) - 1000 && P(d.analyzed_msg_ts) <= P(w.customerLastAt) + 1000 : P(d.created_at) >= P(t.customer_turn_at);
    return inTurn && P(d.created_at) <= until;
  }).pop() ?? null;
  // 2026-11-11 見張り専用の場面（watchScenes・LINE_WATCH_SCENE_V2=off で戻す）: TPO の落ちる型とお客様の文から場面を引く（generate-reply の場面は変えない）
  const scene = sceneKeyOf({ brainAction: t.brain_action, brainReplyMode: t.brain_reply_mode, tpoLabel: t.tpo_label, intent: dec?.intent ?? ctx.intentFallback ?? null, convStatus: t.conv_status, postApply, watchScenes: true, customerText });
  const draftAt = t.draft_last_at ?? t.draft_first_at;
  const patch: Record<string, unknown> = {
    staff_first_at: w.staffFirstAt,
    staff_texts: w.texts.map((x) => ({ at: x.at, burst: x.burst, text: x.text.slice(0, 2000) })),
    // 2026-11-13 作業員1（WATCH_AIX_RECORD_V2=on）: 1件の AIX を細かい欄で残す（下の種類・物件の状態・何通目・ブレインの勧めと同じか・直したか・見積・押した人）
    staff_aix: watchAixRecordV2On()
      ? toAixRecords((ctx.presses as ReadonlyArray<AixLogRow>).filter((p) => w.presses.some((q) => q.at === p.created_at)), (at) => w.presses.find((q) => q.at === at)?.burst ?? false, ctx.writerOf)
      : w.presses.map((p) => ({ aix_type: p.aix_type, check_pattern: p.check_pattern, at: p.at, burst: p.burst })),
    decision_id: dec?.id ?? null,
    verdict: j.verdict,
    verdict_detail: j.detail,
    scene_key: scene.key,
    draft_ready_before_staff: draftAt && w.staffFirstAt ? P(draftAt) <= P(w.staffFirstAt) : null,
    ...(ctx.hasVersionCol !== false ? { judge_version: JUDGE_VERSION } : {}),
    evaluated_at: new Date(nowMs).toISOString(),
  };
  return { judgement: j, scene, window: w, draftSrc: pick.src, decision: dec, postApply, patch };
}
