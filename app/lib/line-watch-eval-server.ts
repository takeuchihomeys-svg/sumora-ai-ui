// app/lib/line-watch-eval-server.ts
// LINE の見張り 2段目の DB 側（cron line-watch-eval・line-watch-daily から呼ぶ）。決まりは全部純関数（line-watch-judge.ts・line-watch-daily.ts）。
//   evaluateLineWatchTurns … 番ごとに「実際」の列（staff_first_at・staff_texts・staff_aix・decision_id・draft_ready_before_staff）と
//                            判定（verdict・verdict_detail・scene_key・judge_version・evaluated_at）を書く。書くのは line_watch_turns の2段目の列だけ
//                            （updated_at は触らない＝1段目の「控えの様子」はトリガーの書き込みだけを数える）
//   buildLineWatchDailyReport … 毎日のまとめ（場面ごとの一致率・最終チェックの段ごと・返信遅れ・約束・カレンダー C1〜C7・検索・👍✋）
// LLM なし。送信・AIX・会話の表には一切書かない。
import { screeningAdminSupabaseKey } from "@/app/lib/supabase-server-key";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@supabase/supabase-js";
import { pickJudgeDraft, JUDGE_VERSION, type WindowMsg, type WindowPress, type Verdict, type VerdictDetail } from "./line-watch-judge";
import { watchAixRecordV2On } from "./aix-record";
import { watchWriterDeviceFirstOn } from "./staff-writer";
import { evalWatchTurn } from "./line-watch-turn-eval";
import { watchPostApplyScopeEnabled, findDuplicateTurns, mergeCapture, findCaptureStalls, captureStallLine, watchStallCheckEnabled, type PostApplyTimeline, type CaptureStall } from "./line-watch-scope";
import {
  sceneStats, finalCheckStats, lateStats, screeningCalendarDiff, reviewStats, buildLineWatchDaily, dailyLines, jstDayStartMs, jstYmd,
  type StatTurn, type OurViewing, type ScreeningTask, type C7Finding,
} from "./line-watch-daily";
import { isTestConversation } from "./test-conversations";
import { applicationLineDocsOnlyOn, isFilledApplicationForm, APPLICATION_FORM_PREFILTER, applicationFormLineEnabled } from "./post-apply";
import { isGuarantorContactFilled } from "./guarantor-contact-filled";
import { loadLineWatch } from "./line-watch-server";
import { BRAIN_AIX_LABELS } from "./aix-button-view";
import { detectOutgoingResidue } from "./outgoing-residue";
import { draftToSendableText } from "./draft-text";
import { shadowAutoGate, shadowAutoGateEnabled, watchGroundText, type ShadowGate } from "./shadow-auto-gate";
import { shadowUnlockTable, type UnlockTurn } from "./shadow-unlock";
import { currentSwitchStage, runWithSwitchStage } from "./switch-stage";
import { loadRolloutOverrides } from "./rollout";

const HOUR = 3600_000;
const DAY = 24 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString();
const P = (s: string) => Date.parse(s);

async function readAll<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = 20_000): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < max; i += 1000) {
    const r = await q(i, i + 999);
    if (r.error) throw new Error(r.error.message);
    const d = (r.data ?? []) as T[];
    rows.push(...d);
    if (d.length < 1000) break;
  }
  return rows;
}
async function withConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  async function worker() { while (i < items.length) { const idx = i++; await fn(items[idx]); } }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const EMPTY_TIMELINE: PostApplyTimeline = { applicationPushes: [], idDocuments: [] };

/**
 * 会話ごとの申込の記録（時刻つき・全期間）。loadPostApplyFacts（post-apply.ts）と同じ表・同じ条件で、最後の1つでなく全部を読む。
 *   どれか読めなければ例外（呼び出し側は status だけに戻す）。会話ごとの件数は少ない（押下・書類は1会話で数件）
 */
export async function loadPostApplyTimelines(sb: SupabaseClient, convIds: string[]): Promise<Map<string, PostApplyTimeline>> {
  const out = new Map<string, PostApplyTimeline & { applicationPushes: string[]; idDocuments: string[] }>();
  const get = (id: string) => out.get(id) ?? out.set(id, { applicationPushes: [], idDocuments: [] }).get(id)!;
  for (let i = 0; i < convIds.length; i += 50) {
    const chunk = convIds.slice(i, i + 50);
    const [push, docs, conv] = await Promise.all([
      readAll<{ conversation_id: string; created_at: string }>((f, t) => sb.from("aix_usage_logs").select("conversation_id, created_at").in("conversation_id", chunk).eq("aix_type", "application_push").order("created_at").order("id").range(f, t)),
      readAll<{ conversation_id: string; created_at: string }>((f, t) => sb.from("messages").select("conversation_id, created_at").in("conversation_id", chunk).eq("sender", "customer").in("image_type", ["id_document", "income_document"]).order("created_at").order("id").range(f, t)),
      sb.from("conversations").select("id, status_manual_back_at, deepseek_cutoff_at").in("id", chunk),
    ]);
    if (conv.error) throw new Error(`conversations: ${conv.error.message}`);
    for (const p of push) get(p.conversation_id).applicationPushes.push(p.created_at);
    for (const d of docs) get(d.conversation_id).idDocuments.push(d.created_at);
    for (const c of (conv.data ?? []) as Array<{ id: string; status_manual_back_at: string | null; deepseek_cutoff_at: string | null }>) {
      const g = get(c.id); g.statusManualBackAt = c.status_manual_back_at; g.deepseekCutoffAt = c.deepseek_cutoff_at;
    }
  }
  // 2026-11-30 作業員A（#882・APPLICATION_LINE_DOCS_ONLY・既定 off）: 申込の線を書類だけにした時だけ、記入済みの申込フォームの時刻も読む（loadPostApplyFacts と同じ語の絞り＋判定）。
  //   読めなければフォームは付けない＝その会話は今まで通り押下も線（docsOnly を付けない）
  if (applicationLineDocsOnlyOn() && applicationFormLineEnabled()) {
    for (let i = 0; i < convIds.length; i += 50) {
      const chunk = convIds.slice(i, i + 50);
      try {
        const forms = await readAll<{ conversation_id: string; created_at: string; text: string | null }>((f, t) => sb.from("messages").select("conversation_id, created_at, text").in("conversation_id", chunk).eq("sender", "customer").or(APPLICATION_FORM_PREFILTER).order("created_at").order("id").range(f, t));
        for (const id of chunk) { const g = get(id); g.docsOnly = true; g.applicationForms = []; }
        for (const m of forms) if (isFilledApplicationForm(m.text) || isGuarantorContactFilled(m.text)) (get(m.conversation_id).applicationForms as string[]).push(m.created_at);
      } catch (e) {
        console.warn("[line-watch] 申込フォームの時刻が読めない（今まで通り押下も線）:", e instanceof Error ? e.message : String(e));
      }
    }
  }
  return out;
}

type TurnRow = {
  id: number; conversation_id: string; customer_turn_at: string; customer_last_at?: string | null; conv_status: string | null;
  draft_last: string | null; draft_last_at: string | null; draft_first: string | null; draft_first_at: string | null; draft_versions: number | null; draft_sentinel: string | null;
  brain_action: string | null; brain_reply_mode: string | null; brain_versions: number | null; tpo_label: string | null;
  verdict: Verdict | null; verdict_detail: VerdictDetail | null; judge_version: string | null; evaluated_at: string | null;
  /** 2026-11-11 影の関所の材料（読むだけ） */
  final_check?: unknown; draft_sentinel_at?: string | null;
};
type Msg = WindowMsg & { conversation_id: string };
type Press = WindowPress & { conversation_id: string };
type Decision = { id: string; conversation_id: string; created_at: string; analyzed_msg_ts: string | null; intent: string | null };

export type EvalOptions = {
  nowMs?: number; dry?: boolean; days?: number; backlogDays?: number; limit?: number;
  /** 2026-11-11 監査用（scripts/shadow-gate-table.ts）: 判定済みの番も読み直す（dry と一緒に使う） */
  reevalFinal?: boolean;
  /** 2026-11-11 付け直し（scripts/line-watch-rejudge.ts --same-as-cron）: 埋め戻しの行（verdict_detail.backfill）は読み直さない（印と材料の無い所の na を残す） */
  skipBackfill?: boolean;
  /** 2026-11-11 監査用: 書く列（patch）を結果の rows に集める（dry と一緒に使う） */
  collect?: boolean;
};
export type EvalResult = {
  ok: boolean; dry: boolean; judgeVersion: string;
  read: number; judged: number; pending: number; skippedFinal: number; updated: number; failed: number; orphans: number;
  verdicts: Record<string, number>; reasons: Record<string, number>; scenes: Record<string, number>;
  /** 2026-10-23 v8: 本来の AIX の当てはめ（aix-should-be）。手打ち・押し間違いで一致に直した数・当てたが違った数 */
  mapping: { hand: number; mis_press: number; unmatched: number };
  samples: Array<Record<string, unknown>>;
  /** 2026-11-11 影の関所（auto_eligible）: 送っていた番・止めた最初の線ごとの数 */
  shadow: { recorded: number; would_send: number; reasons: Record<string, number> };
  /** opt.collect の時だけ: 番ごとの書く列 */
  rows?: Array<{ id: number; conversation_id: string; customer_turn_at: string; final_check: unknown; patch: Record<string, unknown> }>;
  errors: string[];
};

/**
 * 番の突き合わせ。直近 days 日（既定4日）の番は毎晩やり直す（窓が閉じるまで・規則の版が変わった時）＋ backlogDays 日の未判定の番。
 *   窓が閉じて同じ版で判定済みの番は読み直さない。
 */
export async function evaluateLineWatchTurns(sb: SupabaseClient, opt: EvalOptions = {}): Promise<EvalResult> {
  // 2026-12-25 作業員W2（#1720 ③ の下調べで見つけた「決めたのに届いていない」）: 判定の中で段階で読むスイッチ（WATCH_FIRST_MOVE・LINE_WATCH_EVAL_V2）は
  //   入れ物（ALS）の外だと表（rollout_overrides）が効かず、手元の付け直し（scripts/line-watch-rejudge.ts --same-as-cron --apply）は env だけで読む
  //   ＝WATCH_FIRST_MOVE は表で all（12/17〜）なのに 12/23 23時の付け直し 585行・12/25 6時の 7行で verdict_detail.first_move が全部落ちた（cron の 12/24 20:40 は 27/27）。
  //   入れ物が無い時だけ、会話 id なし（表の all／off だけ効く＝今の入れ物の外の読みと同じ範囲）の入れ物で回す。
  //   表は毎回読み直す（rollout-watch と同じ fresh・番ごとの 0.3秒の待ちの上限は付けない＝まとめて回す仕事なので待ってよい）。表が読めない時は今まで通り（入れ物なし）
  if (currentSwitchStage()) return evaluateLineWatchTurnsIn(sb, opt);
  const overrides = await loadRolloutOverrides(Date.now(), { fresh: true }).catch(() => null);
  if (!overrides) return evaluateLineWatchTurnsIn(sb, opt);
  return runWithSwitchStage({ conversationId: null, overrides, loadedAt: Date.now(), fellBack: false }, () => evaluateLineWatchTurnsIn(sb, opt));
}
async function evaluateLineWatchTurnsIn(sb: SupabaseClient, opt: EvalOptions): Promise<EvalResult> {
  const nowMs = opt.nowMs ?? Date.now();
  const dry = !!opt.dry;
  const res: EvalResult = { ok: true, dry, judgeVersion: JUDGE_VERSION, read: 0, judged: 0, pending: 0, skippedFinal: 0, updated: 0, failed: 0, orphans: 0, verdicts: {}, reasons: {}, scenes: {}, mapping: { hand: 0, mis_press: 0, unmatched: 0 }, samples: [], shadow: { recorded: 0, would_send: 0, reasons: {} }, errors: [] };
  // 2段目の SQL（judge_version の列）を流す前でも回る（版の列なしで読み・書く。毎晩やり直すだけで中身は同じ）
  let hasVersionCol = true;
  const colsOf = (v: boolean) => `id, conversation_id, customer_turn_at, customer_last_at, conv_status, draft_last, draft_last_at, draft_first, draft_first_at, draft_versions, draft_sentinel, brain_action, brain_reply_mode, brain_versions, tpo_label, verdict, verdict_detail, evaluated_at, final_check, draft_sentinel_at${v ? ", judge_version" : ""}`;
  const read = (v: boolean) => Promise.all([
    readAll<TurnRow>((f, t) => sb.from("line_watch_turns").select(colsOf(v)).gte("customer_turn_at", iso(nowMs - (opt.days ?? 4) * DAY)).order("customer_turn_at").order("id").range(f, t), opt.limit ?? 5000),
    readAll<TurnRow>((f, t) => sb.from("line_watch_turns").select(colsOf(v)).is("evaluated_at", null).gte("customer_turn_at", iso(nowMs - (opt.backlogDays ?? 30) * DAY)).order("customer_turn_at").order("id").range(f, t), opt.limit ?? 5000),
  ]);
  let recent: TurnRow[], backlog: TurnRow[];
  try { [recent, backlog] = await read(true); }
  catch (e) {
    if (!/judge_version/.test(e instanceof Error ? e.message : String(e))) throw e;
    hasVersionCol = false;
    res.errors.push("judge_version の列が無い（2段目の SQL を流す前）→ 版なしで判定");
    [recent, backlog] = await read(false);
  }
  // 2026-11-21 作業員K2（台帳 #313・WATCH_REOPEN_ON_NEW_CUSTOMER=on の時だけ・既定 off・watch-reopen.ts）: 判定の後に同じ番にお客様の発言が足された行（直近の customer_last_at）も読む
  const reopen = await import("@/app/lib/watch-reopen");
  const reopenOn = reopen.watchReopenOn();
  let reopened: TurnRow[] = [];
  if (reopenOn) {
    try { reopened = (await readAll<TurnRow>((f, t) => sb.from("line_watch_turns").select(colsOf(hasVersionCol)).gte("customer_last_at", iso(nowMs - (opt.days ?? 4) * DAY)).lt("customer_turn_at", iso(nowMs - (opt.days ?? 4) * DAY)).order("customer_turn_at").order("id").range(f, t), opt.limit ?? 5000)).filter(reopen.needsReopen); }
    catch (e) { res.errors.push(`reopen: ${e instanceof Error ? e.message : String(e)}`); }
  }
  const byId = new Map<number, TurnRow>();
  for (const r of [...recent, ...backlog, ...reopened]) byId.set(r.id, r);
  const turns = [...byId.values()].filter((t) => {
    if (opt.skipBackfill && (t.verdict_detail as Record<string, unknown> | null)?.backfill) { res.skippedFinal++; return false; }
    const done = !opt.reevalFinal && t.judge_version === JUDGE_VERSION && t.verdict_detail?.final === true && !!t.evaluated_at && !(reopenOn && reopen.needsReopen(t as { customer_last_at?: string | null; evaluated_at?: string | null }));
    if (done) res.skippedFinal++;
    return !done;
  });
  res.read = byId.size;
  if (!turns.length) return res;

  const convIds = [...new Set(turns.map((t) => t.conversation_id))];
  const since = iso(Math.min(...turns.map((t) => P(t.customer_turn_at))) - HOUR);
  const msgs: Msg[] = [], presses: Press[] = [], decisions: Decision[] = [];
  const existing = new Set<string>();
  const pcOf = new Map<string, string>();
  for (let i = 0; i < convIds.length; i += 50) {
    const chunk = convIds.slice(i, i + 50);
    // 2026-10-07: お礼・了承の番の読むべき範囲（こちらの直前の返事・72時間以内）を決めるため、番の4日前から読む（窓の判定は番より後だけを見るので変わらない）
    msgs.push(...await readAll<Msg>((f, t) => sb.from("messages").select(watchWriterDeviceFirstOn() /* 2026-11-23 作業員A: 端末の書き手（既定 off） */ ? "conversation_id, sender, created_at, text, is_aix_generated, staff_writer, staff_writer_source" : "conversation_id, sender, created_at, text, is_aix_generated").in("conversation_id", chunk).gte("created_at", iso(P(since) - 4 * DAY)).order("created_at").order("id").range(f, t)));
    presses.push(...await readAll<Press>((f, t) => sb.from("aix_usage_logs").select(watchAixRecordV2On() ? "conversation_id, aix_type, check_pattern, created_at, sent_at, picker_choices, prop_statuses, suggested_action, was_edited, send_mode, estimate_sent, line_message_id" : "conversation_id, aix_type, check_pattern, created_at").in("conversation_id", chunk).gte("created_at", since).not("aix_type", "is", null).order("created_at").order("id").range(f, t)));
    decisions.push(...await readAll<Decision>((f, t) => sb.from("brain_decision_logs").select("id, conversation_id, created_at, analyzed_msg_ts, intent:digest->>intent").in("conversation_id", chunk).gte("created_at", since).order("created_at").order("id").range(f, t)));
    const cv = await sb.from("conversations").select("id, property_customer_id").in("id", chunk);
    if (cv.error) throw new Error(cv.error.message);
    for (const c of (cv.data ?? []) as Array<{ id: string; property_customer_id?: string | null }>) { existing.add(c.id); if (c.property_customer_id) pcOf.set(c.id, c.property_customer_id); }
  }
  // 2026-11-11 影の関所: 金額の根拠の登録の家賃（auto-reply-dispatch と同じ3つ）。読めなくても判定は止めない（根拠が減る＝止める側）
  const gateOn = shadowAutoGateEnabled();
  const rentsOf = new Map<string, { rent_min: number | null; rent_max: number | null; initial_cost_limit: number | null }>();
  if (gateOn && pcOf.size) {
    const pcIds = [...new Set(pcOf.values())];
    for (let i = 0; i < pcIds.length; i += 100) {
      const r = await sb.from("property_customers").select("id, rent_min, rent_max, initial_cost_limit").in("id", pcIds.slice(i, i + 100));
      if (r.error) { res.errors.push(`shadow_rents: ${r.error.message}`); break; }
      for (const p of (r.data ?? []) as Array<{ id: string; rent_min: number | null; rent_max: number | null; initial_cost_limit: number | null }>) rentsOf.set(p.id, p);
    }
  }
  // 2026-10-20 ①: 番の時点の申込以降（下書きの関所と同じ resolvePostApply）。記録は全期間（申込へ押下・書類は番より前の古い物も要る）。
  //   読めない時は status だけ（今まで通り）で判定し、errors に残す。戻す: LINE_WATCH_POSTAPPLY_SCOPE=off
  const timelines = watchPostApplyScopeEnabled() ? await loadPostApplyTimelines(sb, convIds).catch((e) => { res.errors.push(`post_apply_timeline: ${e instanceof Error ? e.message : String(e)}`); return null; }) : null;
  const group = <T extends { conversation_id: string }>(rows: T[]) => { const m = new Map<string, T[]>(); for (const r of rows) { if (!m.has(r.conversation_id)) m.set(r.conversation_id, []); m.get(r.conversation_id)!.push(r); } return m; };
  const mBy = group(msgs), pBy = group(presses), dBy = group(decisions);
  // 2026-11-13 作業員1（WATCH_AIX_RECORD_V2=on）: 押した AIX の送信の書き手（messages.staff_writer・line_message_id で結ぶ＝押した人）
  const writerByLmid = new Map<string, { writer: string | null; basis: string | null }>();
  if (watchAixRecordV2On()) {
    const lmids = [...new Set((presses as Array<{ line_message_id?: string | null }>).map((p) => p.line_message_id).filter((x): x is string => !!x))];
    for (let i = 0; i < lmids.length; i += 100) {
      const r = await sb.from("messages").select("line_message_id, staff_writer, staff_writer_confidence").in("line_message_id", lmids.slice(i, i + 100));
      if (r.error) { res.errors.push(`aix_writer: ${r.error.message}`); break; }
      for (const m of (r.data ?? []) as Array<{ line_message_id: string; staff_writer: string | null; staff_writer_confidence: string | null }>) writerByLmid.set(m.line_message_id, { writer: m.staff_writer, basis: m.staff_writer_confidence ?? null });
    }
  }
  // 2026-10-20 ④: 番の鍵（連投の最初のお客様の発言）が消えた・時刻が変わった重複行 → 本物の行に寄せる（重複行は数えない・本物の行は空の控えを重複行の値で埋めて判定）
  const custTimes = new Map<string, string[]>();
  for (const m of msgs) if (m.sender === "customer") { if (!custTimes.has(m.conversation_id)) custTimes.set(m.conversation_id, []); custTimes.get(m.conversation_id)!.push(m.created_at); }
  const dupOf = findDuplicateTurns([...byId.values()], custTimes);
  const dupByReal = new Map<number, TurnRow>();
  for (const [dupId, realId] of dupOf) { const d = byId.get(dupId); if (d && !dupByReal.has(realId)) dupByReal.set(realId, d); }

  type Update = { id: number; patch: Record<string, unknown> };
  const updates: Update[] = [];
  const orphanIds: number[] = [];
  for (const t0 of turns) {
    if (!existing.has(t0.conversation_id)) { orphanIds.push(t0.id); continue; }
    const dupRow = dupByReal.get(t0.id);
    const mg = dupRow ? mergeCapture(t0, dupRow as unknown as Record<string, unknown>) : null;
    const t = mg ? mg.merged : t0;
    // 2026-10-08: 番1行の判定は line-watch-turn-eval.evalWatchTurn（過去の番の埋め戻しと同じ関数・中身はここから移した物）
    const ev = evalWatchTurn(t, { msgs: mBy.get(t.conversation_id) ?? [], presses: pBy.get(t.conversation_id) ?? [], writerOf: (id) => writerByLmid.get(id) ?? null, decisions: dBy.get(t.conversation_id) ?? [], nowMs, hasVersionCol, postApplyTimeline: timelines?.get(t.conversation_id) ?? (timelines ? EMPTY_TIMELINE : null) });
    const { scene, window: w, patch } = ev;
    let j = ev.judgement;
    if (mg?.filled.length) { j = { ...j, detail: { ...j.detail, merged_from: { id: dupRow!.id, cols: mg.filled } } }; patch.verdict_detail = j.detail; }
    // 2026-11-21 統括役の決め（WATCH_REOPEN_ON_NEW_CUSTOMER=on の時）: 版は上げず、読み直した行の詳細に「読み直した印」（前の判定の時刻・理由）を残す。
    //   作業員L の連携の地図の数えは、この印のある行を前の日との比べから外す
    if (reopenOn && reopen.needsReopen(t0 as { customer_last_at?: string | null; evaluated_at?: string | null }) && patch.verdict_detail) {
      j = { ...j, detail: { ...j.detail, reopened: { prev_evaluated_at: t0.evaluated_at, reason: "customer_after_final" } } as typeof j.detail };
      patch.verdict_detail = j.detail;
    }
    const realId = dupOf.get(t.id);
    if (realId != null) {
      // 重複行: 数えない（na・duplicate_of）。窓が閉じたかは元の判定のまま（閉じていれば毎晩読み直さない）
      j = { verdict: "na", detail: { ...j.detail, reason: "duplicate_turn", duplicate_of: realId } };
      patch.verdict = j.verdict; patch.verdict_detail = j.detail;
    }
    // 2026-10-20 review: 自動返信化の関所（cron/auto-reply-readiness・watch-aix-match）は今までの数え方のまま。
    //   ①（番の時点の申込以降）・④（重複行の寄せ）で aix_verdict が今までと変わる番は、今までの値を guard_aix_verdict に残す
    //   （無い時は "none"）。関所はこちらを先に読む＝見張りの数え方の直しで関所が緩まない（実データで application_push 等が緩む向きだった）
    if (timelines || mg || realId != null) {
      const legacy = evalWatchTurn(t0, { msgs: mBy.get(t0.conversation_id) ?? [], presses: pBy.get(t0.conversation_id) ?? [], decisions: dBy.get(t0.conversation_id) ?? [], nowMs, hasVersionCol }).judgement.detail.aix_verdict ?? null;
      const fd = patch.verdict_detail as VerdictDetail;
      if (legacy !== (fd.aix_verdict ?? null)) { fd.guard_aix_verdict = legacy ?? "none"; j = { ...j, detail: fd }; }
    }
    const pick = pickJudgeDraft({ ...t, customer_last_at: w.customerLastAt });
    // 2026-11-11 影の関所（3段目・記録だけ・送信の経路にはつながない）: この会話が自動だったら、この番に何を送ったか／どの線で止めたか。
    //   重複行は数えない。止める SHADOW_AUTO_GATE=off（shadow-auto-gate.ts）
    if (gateOn && realId == null) {
      try {
        const pc = pcOf.get(t.conversation_id);
        const gate: ShadowGate = shadowAutoGate({
          draft: pick.draft, draftSrc: ev.draftSrc, sentinel: t.draft_sentinel, sentinelAt: t.draft_sentinel_at ?? null, draftAt: t.draft_last_at ?? t.draft_first_at,
          convStatus: t.conv_status, postApply: ev.postApply, brainReplyMode: t.brain_reply_mode, brainAction: t.brain_action,
          finalCheck: t0.final_check ?? null,
          groundText: watchGroundText(mBy.get(t.conversation_id) ?? [], w.customerLastAt, pc ? rentsOf.get(pc) ?? null : null),
          groundExtra: false,
          outOfTopicActs: (j.detail as { out_of_topic_acts?: string[] }).out_of_topic_acts ?? null,
          draftReadyBeforeStaff: (patch.draft_ready_before_staff as boolean | null | undefined) ?? null,
        });
        patch.auto_eligible = gate;
        res.shadow.recorded++;
        if (gate.would_send) res.shadow.would_send++;
        res.shadow.reasons[gate.reason] = (res.shadow.reasons[gate.reason] ?? 0) + 1;
      } catch (e) { if (res.errors.length < 5) res.errors.push(`shadow_gate: ${e instanceof Error ? e.message : String(e)}`); }
    }
    updates.push({ id: t.id, patch });
    if (j.verdict) { res.judged++; res.verdicts[j.verdict] = (res.verdicts[j.verdict] ?? 0) + 1; } else res.pending++;
    res.reasons[j.detail.reason] = (res.reasons[j.detail.reason] ?? 0) + 1;
    if (j.detail.should_be && j.verdict) { if (j.detail.reason === "same_via_mapping") res.mapping[j.detail.should_be.via]++; else if (!j.detail.should_be.match) res.mapping.unmatched++; }
    res.scenes[scene.key] = (res.scenes[scene.key] ?? 0) + 1;
    if (res.samples.length < 12 && !isTestConversation(t.conversation_id)) {
      res.samples.push({ turn: t.id, conv: t.conversation_id.slice(0, 8), at: t.customer_turn_at, scene: scene.key, verdict: j.verdict, reason: j.detail.reason, draft: (pick.draft ?? "").slice(0, 60), staff: w.texts.filter((x) => x.burst).map((x) => x.text).join(" / ").slice(0, 60), aix: w.presses.map((p) => p.aix_type).join(",") });
    }
  }
  res.orphans = orphanIds.length;
  if (opt.collect) res.rows = updates.map((u) => ({ id: u.id, conversation_id: byId.get(u.id)?.conversation_id ?? "", customer_turn_at: byId.get(u.id)?.customer_turn_at ?? "", final_check: byId.get(u.id)?.final_check ?? null, patch: u.patch }));
  if (dry) return res;

  await withConcurrency(updates, 8, async (u) => {
    const { error } = await sb.from("line_watch_turns").update(u.patch).eq("id", u.id);
    if (error) { res.failed++; if (res.errors.length < 5) res.errors.push(error.message); } else res.updated++;
  });
  // 消えた会話の番（1段目の SQL の約束「消えた会話の行は2段目の掃除で消す」）
  if (orphanIds.length) {
    const { error } = await sb.from("line_watch_turns").delete().in("id", orphanIds);
    if (error) res.errors.push(`orphans: ${error.message}`);
  }
  res.ok = res.failed === 0;
  return res;
}

// ─────────────────────────────────────────────────────────────
// 毎日のまとめ
// ─────────────────────────────────────────────────────────────
type StatRow = StatTurn & { final_check: unknown; staff_first_at: string | null; verdict_review: string | null; verdict_review_verdict: string | null; verdict_review_rule: string | null; verdict_reviewed_at: string | null };

/** 申込ツールの DB（読むだけ）。環境変数が無い手元では null */
function screeningClient(): SupabaseClient | null {
  const url = process.env.SCREENING_ADMIN_SUPABASE_URL, key = screeningAdminSupabaseKey();
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

/** C7: こちらの内覧の予定（今日〜45日）と申込ツールの daily_tasks（同じ範囲）を照らす（申込ツールは読むだけ・コードは触らない） */
export async function checkScreeningCalendar(sb: SupabaseClient, nowMs: number): Promise<{ measured: boolean; reason?: string; findings: C7Finding[]; tasks?: number; ours?: number }> {
  const scr = screeningClient();
  if (!scr) return { measured: false, reason: "SCREENING_ADMIN_SUPABASE_URL／_ANON_KEY が無い（手元。本番のサーバーには有る）", findings: [] };
  const todayYmd = jstYmd(nowMs);
  const endYmd = jstYmd(nowMs + 45 * DAY);
  const ev = await sb.from("calendar_events").select("id, conversation_id, customer_name, event_type, title, start_at, all_day, notes, is_done")
    .eq("event_type", "viewing").gte("start_at", iso(jstDayStartMs(nowMs))).lte("start_at", iso(nowMs + 46 * DAY)).order("start_at").order("id").limit(2000);
  if (ev.error) return { measured: false, reason: `calendar_events: ${ev.error.message}`, findings: [] };
  const tk = await scr.from("daily_tasks").select("id, customer_name, content, date, time, end_time, done").gte("date", todayYmd).lte("date", endYmd).order("date").order("id").limit(3000);
  if (tk.error) return { measured: false, reason: `申込ツールの daily_tasks: ${tk.error.message}`, findings: [] };
  const ours = ((ev.data ?? []) as OurViewing[]).filter((e) => !e.conversation_id || !isTestConversation(e.conversation_id));
  const findings = screeningCalendarDiff({ ours, tasks: (tk.data ?? []) as ScreeningTask[], todayYmd });
  return { measured: true, findings, tasks: (tk.data ?? []).length, ours: ours.length };
}

/**
 * 2026-10-02 竹内「監視が防げる部分」: 直近24時間に送った文・予約中の文・今の下書き（24時間以内に更新）の機械の名残を探す。
 *   送信 API・予約送信の最後の網（outgoing-residue.ts）をすり抜けた物・網の前で止まった下書きを毎日のまとめに出す。テスト用の会話は数えない
 */
async function findOutgoingResidue(sb: SupabaseClient, nowMs: number): Promise<NonNullable<Parameters<typeof buildLineWatchDaily>[0]["residue"]>> {
  const out: NonNullable<Parameters<typeof buildLineWatchDaily>[0]["residue"]> = [];
  const since = iso(nowMs - DAY);
  const sent = await readAll<{ conversation_id: string; text: string | null }>((f, t) => sb.from("messages").select("conversation_id, text").eq("sender", "staff").gte("created_at", since).order("created_at").range(f, t), 10_000);
  const sch = await readAll<{ conversation_id: string | null; text: string | null }>((f, t) => sb.from("scheduled_messages").select("conversation_id, text").in("status", ["pending", "sending"]).range(f, t), 2_000);
  const drafts = await readAll<{ id: string; ai_draft: string | null }>((f, t) => sb.from("conversations").select("id, ai_draft").not("ai_draft", "is", null).gte("updated_at", since).range(f, t), 5_000);
  const push = (where: "sent" | "scheduled" | "draft", cid: string | null, text: string | null) => {
    if (cid && isTestConversation(cid)) return;
    const hits = detectOutgoingResidue(text);
    if (hits.length) out.push({ where, name: null, conversation_id: cid, labels: hits.map((h) => h.label) });
  };
  for (const m of sent) push("sent", m.conversation_id, m.text);
  for (const m of sch) push("scheduled", m.conversation_id, m.text);
  for (const c of drafts) push("draft", c.id, draftToSendableText(c.ai_draft));
  const ids = [...new Set(out.map((r) => r.conversation_id).filter((x): x is string => !!x))];
  if (ids.length) {
    const r = await sb.from("conversations").select("id, customer_name").in("id", ids.slice(0, 200));
    const nm = new Map(((r.data ?? []) as Array<{ id: string; customer_name: string | null }>).map((c) => [c.id, c.customer_name]));
    for (const o of out) o.name = o.conversation_id ? nm.get(o.conversation_id) ?? null : null;
  }
  return out;
}

/**
 * 2026-10-20 ②: 見張りの控えの止まり（line-watch-scope.findCaptureStalls）。fromMs〜toMs の営業時間（JST 10〜20）で、
 *   ブレインの判断（brain_decision_logs）があるのに控えの欄が埋まった番（brain_at・draft_first_at・draft_last_at）が2時間以上0件の区間。
 *   読むだけ（書かない・送らない）。テスト用の会話は両方とも数えない
 */
export async function checkCaptureStalls(sb: SupabaseClient, opt: { fromMs: number; toMs: number }): Promise<{ stalls: CaptureStall[]; decisions: number; captures: number; line: string }> {
  const from = iso(opt.fromMs), to = iso(opt.toMs);
  const [decs, caps] = await Promise.all([
    readAll<{ conversation_id: string | null; created_at: string }>((f, t) => sb.from("brain_decision_logs").select("conversation_id, created_at").gte("created_at", from).lt("created_at", to).order("created_at").order("id").range(f, t), 20_000),
    readAll<{ conversation_id: string; brain_at: string | null; draft_first_at: string | null; draft_last_at: string | null }>((f, t) => sb.from("line_watch_turns").select("conversation_id, brain_at, draft_first_at, draft_last_at")
      .or(`and(brain_at.gte.${from},brain_at.lt.${to}),and(draft_first_at.gte.${from},draft_first_at.lt.${to}),and(draft_last_at.gte.${from},draft_last_at.lt.${to})`).order("id").range(f, t), 20_000),
  ]);
  const decisions = decs.filter((d) => !d.conversation_id || !isTestConversation(d.conversation_id)).map((d) => d.created_at);
  const captures = caps.filter((c) => !isTestConversation(c.conversation_id)).flatMap((c) => [c.brain_at, c.draft_first_at, c.draft_last_at])
    .filter((x): x is string => !!x && Date.parse(x) >= opt.fromMs && Date.parse(x) < opt.toMs);
  const stalls = findCaptureStalls({ captures, decisions, fromMs: opt.fromMs, toMs: opt.toMs });
  return { stalls, decisions: decisions.length, captures: captures.length, line: captureStallLine(stalls) };
}

export async function buildLineWatchDailyReport(sb: SupabaseClient, opt: { nowMs?: number } = {}) {
  const nowMs = opt.nowMs ?? Date.now();
  const errors: Record<string, string> = {};
  const date = jstYmd(nowMs);
  const dayStart = jstDayStartMs(nowMs);
  let rows: StatRow[] = [];
  const readTurns = (cols: string) => readAll<StatRow>((f, t) => sb.from("line_watch_turns").select(cols)
    .gte("customer_turn_at", iso(nowMs - 35 * DAY)).order("customer_turn_at").order("id").range(f, t), 20_000);
  const baseCols = "conversation_id, customer_turn_at, scene_key, verdict, verdict_detail, final_check, staff_first_at, auto_eligible";
  try { rows = await readTurns(`${baseCols}, verdict_review, verdict_review_verdict, verdict_review_rule, verdict_reviewed_at`); }
  catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // 👍✋の列は2段目の SQL を流した後から。流す前は列なしで数える（まとめは止めない）
    if (/verdict_review/.test(msg)) { try { rows = await readTurns(baseCols); errors.reviews = "👍✋の列が無い（2段目の SQL を流す前）"; } catch (e2) { errors.turns = e2 instanceof Error ? e2.message : String(e2); } }
    else errors.turns = msg;
  }
  const turns = rows.filter((r) => !isTestConversation(r.conversation_id));
  const scenes = sceneStats(turns, nowMs);
  const fc = finalCheckStats(turns, nowMs);
  const late = lateStats(turns, dayStart, nowMs);
  const reviews = reviewStats(turns.filter((t) => t.verdict_reviewed_at && nowMs - P(t.verdict_reviewed_at) < 28 * DAY));
  // 画面と同じ読み（約束・カレンダー C1〜C6・検索・AIX要対応・控えの様子）
  const watch = await loadLineWatch(sb, { nowMs });
  for (const [k, v] of Object.entries(watch.errors)) errors[`watch_${k}`] = v;
  const c7 = await checkScreeningCalendar(sb, nowMs).catch((e) => ({ measured: false, reason: e instanceof Error ? e.message : String(e), findings: [] as C7Finding[] }));
  // 前回のまとめ（場面の解禁／停止の変化を出す）
  let prevScenes: Array<{ scene: string; unlock: boolean; stop: boolean }> | null = null;
  {
    const pr = await sb.from("cron_run_logs").select("result_json, started_at").eq("cron_name", "line-watch-daily").not("result_json", "is", null).lt("started_at", iso(dayStart)).order("started_at", { ascending: false }).limit(1);
    const rj = (pr.data?.[0] as { result_json?: { daily?: { scenes?: Array<{ scene: string; unlock: boolean; stop: boolean }> } } } | undefined)?.result_json;
    prevScenes = rj?.daily?.scenes?.map((s) => ({ scene: s.scene, unlock: !!s.unlock, stop: !!s.stop })) ?? null;
  }
  const names = new Map<string, string | null>();
  {
    const ids = [...new Set(turns.filter((t) => P(t.customer_turn_at) >= nowMs - 2 * DAY).map((t) => t.conversation_id))];
    for (let i = 0; i < ids.length; i += 200) {
      const r = await sb.from("conversations").select("id, customer_name").in("id", ids.slice(i, i + 200));
      for (const c of (r.data ?? []) as Array<{ id: string; customer_name: string | null }>) names.set(c.id, c.customer_name);
    }
  }
  // 事実違い・AIX 違いを知らせる番＝24〜48時間前に来た番（窓は最長24時間なので全部閉じている・毎晩同じ時刻に回るので前回と重ならない）
  const dayTurns = turns.filter((t) => P(t.customer_turn_at) >= nowMs - 2 * DAY && P(t.customer_turn_at) < nowMs - DAY).map((t) => ({ ...t, name: names.get(t.conversation_id) ?? null }));
  let residue: Awaited<ReturnType<typeof findOutgoingResidue>> | undefined;
  try { residue = await findOutgoingResidue(sb, nowMs); } catch (e) { errors.residue = e instanceof Error ? e.message : String(e); }
  const daily = buildLineWatchDaily({
    date, scenes, prevScenes, fc, late, dayTurns, reviews, residue,
    promises: watch.promises.map((p) => ({ name: p.name, kindJa: p.kindJa, hours: p.hours, customerActive: p.customerActive })),
    calendar: watch.calendar.map((c) => ({ code: c.code })),
    c7, search: watch.search, aixPending: watch.aixItems.length,
    capture: { enabled: watch.capture.enabled, turns24h: watch.capture.turns24h, tableReady: watch.capture.tableReady },
    aixLabels: BRAIN_AIX_LABELS,
  });
  // 2026-10-20 ②: 控えの止まり（直近24時間の営業時間）。記録（cron_run_logs・画面の「今日のまとめ」）だけ・LINE には送らない。止める LINE_WATCH_STALL_CHECK=off
  let captureStall: Awaited<ReturnType<typeof checkCaptureStalls>> | null = null;
  if (watchStallCheckEnabled()) {
    try { captureStall = await checkCaptureStalls(sb, { fromMs: nowMs - DAY, toMs: nowMs }); }
    catch (e) { errors.capture_stall = e instanceof Error ? e.message : String(e); }
  }
  const lines = dailyLines(daily, BRAIN_AIX_LABELS);
  if (captureStall?.line) lines.unshift(captureStall.line);
  // 2026-11-11 影の関所の当たりの表（直近28日・場面×自信）。記録だけ（cron_run_logs・LINE には送らない）。弱い場面を見つける物差し（自動送信の解禁にはつながない・竹内さん 11/11「まだ今まで通り」）
  let shadow: { recorded: number; table: ReturnType<typeof shadowUnlockTable> } | null = null;
  try {
    const recent = turns.filter((t) => nowMs - P(t.customer_turn_at) < 28 * DAY) as unknown as UnlockTurn[];
    shadow = { recorded: recent.filter((t) => t.auto_eligible).length, table: shadowUnlockTable(recent).filter((r) => r.n >= 5) };
  } catch (e) { errors.shadow = e instanceof Error ? e.message : String(e); }
  return { ok: Object.keys(errors).length === 0, date, daily, lines, captureStall, shadow, turnsRead: rows.length, c7Detail: c7, errors };
}
export type LineWatchDailyReport = Awaited<ReturnType<typeof buildLineWatchDailyReport>>;
