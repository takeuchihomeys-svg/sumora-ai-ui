// app/lib/customer-memo-server.ts（サーバー専用・DB・DeepSeek。画面側から import しない）
// お客様ごとのメモ（customer-memo.ts）の読み書き・ブレインへの注記・DeepSeek の差分の読み取り・スタッフの手の直し。
//
// 作り方（2026-10-08 竹内さん「人間でいうメモ」）:
//   - 決まった計算で取れる物（もう伝えた事の種類・気持ちの流れの数字）は保存せず毎回組み立てる（鮮度は常に今）
//   - 文から読む必要がある物（芯・妥協・事情・決める人・気にしている事・好き嫌い・NG・具体的に伝えた事・聞かれた事）だけ、
//     ブレインの後（after）に「前回読んだ所より後の通」だけを DeepSeek（推論なし・温度0・固定の前置き＝キャッシュ）で読み、差分の ops を当てて保存する。
//     全文を毎回作り直さない。古い行は retire の印（消さない）。スタッフが付けた・直した行（locked）は DeepSeek が書き換えない。
//   - DeepSeek に渡す前に: 申込の書類・本人確認書類・個人の値の通は落とす（test-pii-guard.applicationMaterialReason）・名前と番号は maskPII・
//     DeepSeek に渡してよい線（post-apply.loadDeepseekCutoff＝申込の記録の後に戻した時刻）より後の通・メモの行だけ渡す・申込中は読まない（申込以降は対象外）。
// 戻す: CUSTOMER_MEMO=off（注記）／CUSTOMER_MEMO_LLM=off（読み取り）／CUSTOMER_MOOD_FLOW=off（気持ちの流れ）
import { mindsetFreshReadEnabled, buildFreshMoodNote } from "@/app/lib/mindset-fresh-read"; // 2026-12-01 作業員A（MINDSET_FRESH_READ・既定 off）
import { supabase } from "@/app/lib/supabase-server";
import { isPostApplyStatus } from "@/app/lib/llm-alt-provider";
import { loadDeepseekCutoff, filterAfterCutoff } from "@/app/lib/post-apply";
import { applicationMaterialReason } from "@/app/lib/test-pii-guard";
import { loadScreeningSensitive, screeningSensitiveInMessages, screeningPiiClaudeEnabled, type ScreeningSensitiveHit } from "@/app/lib/screening-sensitive";
import { maskPIIForAlt } from "@/app/lib/pii-mask";
import { loadAltNameMask } from "@/app/lib/pii-known-names";
import {
  EMPTY_MEMO, CUSTOMER_MEMO_VERSION, MEMO_LLM_SYSTEM, applyMemoOps, buildCustomerMemoNote, buildMemoLlmUser, customerMemoEnabled, memoViewRows,
  memoLlmMessages, memoLlmStaffMaskOn, maskStaffItemsForLlm, mdOf, parseMemoLlmOutput, resolveOpSources, summarizeTold, toldRuleId, type MemoKind, type MemoMsg, type MemoOp, type MemoViewRow, type StoredMemo,
} from "@/app/lib/customer-memo";
import { buildMoodFlowNote, moodFlowEnabled, resolveMoodFlow, type MoodFlow } from "@/app/lib/customer-mood-flow";
import { buildPrevLeadNote, turnReadMode } from "@/app/lib/turn-read";
import { isAckOnlyTurn } from "@/app/lib/ack-topic-scope";
import { buildPaymentTimingNote, extractMoneyReady, paymentTimingEnabled, planApplyTiming, paymentTimingCoreText, type MoneyReady, type ApplyPlan } from "@/app/lib/payment-timing";
// 2026-10-09 竹内さん「決め手の残りはメモとブレインの両方に同じ値で置く」: 決まった計算（customer-mindset.readDecideGaps）を保存せず毎回組み立てる（鮮度は常に今）
import { readDecideGaps, buildDecideGapNote, buildMindsetReplyLinesNote, decideGapEnabled, decideGapLine, hesitationKindOf, type DecideGap, type BrainGap } from "@/app/lib/customer-mindset";
import { readClosingGaps } from "@/app/lib/closing-target";
import { buildMoveTableNote, moveTableMode } from "@/app/lib/mindset-move-table";
import { REAPPLY_MEMO_ID, reapplyMemoText, type ReturnPattern } from "@/app/lib/reapply-customer";
import { PARALLEL_MEMO_ID, PARALLEL_MEMO_ON, PARALLEL_MEMO_OFF } from "@/app/lib/parallel-second";
import { ledgerMemoSyncEnabled, ledgerMemoItems, mergeLedgerMemo, isLedgerMemoItem } from "@/app/lib/ledger-memo";
import { sentLedgerBindEnabled, itemsFromLedger, explainedItemsOf, type LedgerLike } from "@/app/lib/sent-ledger-bind";
// 2026-12-10 竹内さんの決定（電話の後はスタッフが内容を入れる）: 電話の内容の行（callnote:）。材料に載せるのは STAFF_CHECK_NOTE_MATERIAL（既定 off）の時だけ
import { CALL_NOTE_ID_PREFIX, isCallNoteId, callNotesFromMemo, staffCallNotesFromMemo, composeCallNoteText, normalizeCallNoteInput, type CallNoteInput, type StaffCallNote } from "@/app/lib/staff-call-note";
import { maskedCallNoteMaterial } from "@/app/lib/staff-call-note-server";

/**
 * 2026-10-08 竹内さん「メモの読み取りは影で1週間」: DeepSeek が読んだ行（origin=llm）は保存と画面だけ・ブレインと返信には渡さない。
 * 10/08 夕に既定を on（渡す）にした。CUSTOMER_MEMO_LLM_NOTE=off で影（保存と画面だけ）に戻す。見張りは scripts/audit-customer-memo-shadow.ts
 */
export function memoLlmNoteEnabled(env: Record<string, string | undefined> = process.env): boolean {
  // 2026-10-08 竹内さん「1週間ではなくテストで試したら」: 過去の実会話 40（dry-run 8巡・scripts/yuma-memo-dryrun.ts）で ⚠0・誤りの型を線で落とし、YUMA の前後を見て既定を on に（off で影に戻す）
  return (env.CUSTOMER_MEMO_LLM_NOTE ?? "").trim().toLowerCase() !== "off";
}
function forNote(memo: StoredMemo): StoredMemo {
  const m = withoutCallNotes(withoutReapplyItem(memo));
  return memoLlmNoteEnabled() ? m : { ...m, items: m.items.filter((x) => x.origin === "staff") };
}
/** 申込から戻った理由の行（スタッフが選ぶ・REAPPLY_MEMO_ID）はメモの普通の行・注記に出さない（札と申込歴ありの材料で出す＝二重にしない） */
//   2026-10-21（ec4d5990）2番手で申込中（並行で探す）のスタッフの選択（PARALLEL_MEMO_ID）も同じ（札と材料で出す）
const STATE_MEMO_IDS: ReadonlySet<string> = new Set([REAPPLY_MEMO_ID, PARALLEL_MEMO_ID]);
function withoutReapplyItem(memo: StoredMemo): StoredMemo {
  return memo.items.some((x) => STATE_MEMO_IDS.has(x.id)) ? { ...memo, items: memo.items.filter((x) => !STATE_MEMO_IDS.has(x.id)) } : memo;
}

/** 2026-12-10 電話の内容の行（callnote:）はメモの注記・DeepSeek の読み取りに出さない（材料は STAFF_CHECK_NOTE_MATERIAL の別の段で伏せて渡す） */
function withoutCallNotes(memo: StoredMemo): StoredMemo {
  return memo.items.some((x) => isCallNoteId(x.id)) ? { ...memo, items: memo.items.filter((x) => !isCallNoteId(x.id)) } : memo;
}

/** 申込の書類・個人の値の通（決め手の残りを読まない） */
function applicationMaterialReasonSafe(t: string | null | undefined): boolean {
  try { return !!applicationMaterialReason(t); } catch { return false; }
}

const TABLE = "customer_memos";
const DAY = 86_400_000;
/** もう伝えた事・気持ちの流れを数える窓 */
export const MEMO_WINDOW_DAYS = 60;
/** 1回の DeepSeek に渡す通の上限（多い時は新しい方から） */
export const MEMO_LLM_MAX_MSGS = 30;

type Row = { conversation_id: string; items: StoredMemo["items"] | null; hidden_rule_ids: string[] | null; llm_watermark: string | null; llm_at: string | null; version: string | null };

/** テストだけ: 表に書かずに手元の箱で読み書きする（本番＝VERCEL_ENV がある時は使わない）。scripts/yuma-customer-memo-test.ts が置く */
function memoOverride(): Map<string, StoredMemo> | null {
  if (process.env.VERCEL_ENV) return null;
  return (globalThis as { __customerMemoOverride?: Map<string, StoredMemo> }).__customerMemoOverride ?? null;
}

export async function loadCustomerMemo(conversationId: string): Promise<StoredMemo> {
  const ov = memoOverride();
  if (ov) return ov.get(conversationId) ?? { ...EMPTY_MEMO, items: [], hiddenRuleIds: [] };
  const { data, error } = await supabase.from(TABLE).select("conversation_id, items, hidden_rule_ids, llm_watermark, llm_at, version").eq("conversation_id", conversationId).maybeSingle();
  if (error || !data) return { ...EMPTY_MEMO, items: [], hiddenRuleIds: [] }; // 表が無い（migrate 前）時も空で動く
  const r = data as Row;
  return { items: Array.isArray(r.items) ? r.items : [], hiddenRuleIds: r.hidden_rule_ids ?? [], llmWatermark: r.llm_watermark, llmAt: r.llm_at, version: r.version };
}

async function saveCustomerMemo(conversationId: string, memo: StoredMemo): Promise<boolean> {
  const ov = memoOverride();
  if (ov) { ov.set(conversationId, memo); return true; }
  const { error } = await supabase.from(TABLE).upsert({
    conversation_id: conversationId, items: memo.items, hidden_rule_ids: memo.hiddenRuleIds, llm_watermark: memo.llmWatermark, llm_at: memo.llmAt ?? null,
    version: CUSTOMER_MEMO_VERSION, updated_at: new Date().toISOString(),
  }, { onConflict: "conversation_id" });
  if (error) { console.warn("[customer-memo] 保存できない:", error.message); return false; }
  return true;
}

async function loadMessages(conversationId: string, sinceIso: string, limit = 400): Promise<MemoMsg[]> {
  const { data } = await supabase.from("messages").select("sender, text, created_at, is_aix_generated").eq("conversation_id", conversationId).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(limit);
  return ((data ?? []) as Array<{ sender: string; text: string | null; created_at: string; is_aix_generated: boolean | null }>).reverse().map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at, isAix: m.is_aix_generated }));
}

/** 前回までのブレインの気持ちの判断（古い→新しい・最大4）。今回の判断より前の物だけ */
async function loadPrevEmotions(conversationId: string, beforeIso: string): Promise<string[]> {
  return (await loadPrevBrain(conversationId, beforeIso)).emotions;
}
/** 前回のブレインの状態（mindset の state）と決め手の残り（digest.mg）。2026-10-09 */
async function loadPrevBrain(conversationId: string, beforeIso: string): Promise<{ emotions: string[]; state: string | null; hesitation: string | null; gap: BrainGap | null }> {
  const { data } = await supabase.from("brain_decision_logs").select("digest, created_at").eq("conversation_id", conversationId).lt("created_at", beforeIso).not("digest", "is", null).order("created_at", { ascending: false }).limit(8);
  const rows = (data ?? []) as Array<{ digest: { emo?: string | null; ms?: string | null; mg?: { p?: string | null; pt?: string; s?: string; q?: string } | null } | null; created_at: string }>;
  const lastMs = rows.find((r) => r.digest?.ms)?.digest?.ms ?? null;
  const g = rows[0]?.digest?.mg ?? null;
  // 決め手の残りは直前の判断の物だけ（古い判断の残りを今に持ち込まない＝穴:G6）・2日以内
  const fresh = rows[0] && Date.now() - Date.parse(rows[0].created_at) <= 2 * 86_400_000;
  const gap: BrainGap | null = fresh && g && g.pt && (g.s === "a" || g.s === "b" || g.s === "c") ? { point: g.pt, solve: g.s, property: g.p ?? null, quote: g.q ?? "" } : null;
  return { emotions: emotionsOf(rows), state: lastMs ? lastMs.split("|")[0] || null : null, hesitation: lastMs ? lastMs.split("|")[2] || null : null, gap };
}
function emotionsOf(data: ReadonlyArray<{ digest: { emo?: string | null } | null }>): string[] {
  const out: string[] = [];
  for (const r of data as Array<{ digest: { emo?: string | null } | null }>) { const e0 = r.digest?.emo; const e = e0 === "冷めかけ" ? "離れかけ" : e0; if (e && out[out.length - 1] !== e) out.push(e); if (out.length >= 4) break; }
  return out.reverse();
}

export type MemoBundle = {
  memo: StoredMemo; told: ReturnType<typeof summarizeTold>; mood: MoodFlow | null; prevEmotions: string[];
  /** お金を用意できる日（payment-timing・決まった計算） */
  money: MoneyReady | null;
  /** 入居の希望（条件の move_in_time を暦日に・無ければ null） */
  desiredMoveInMs: number | null;
  /** AI の要約（property_customers.ai_summary_json）の言葉づかい・時期感（2026-10-08 竹内「メモの言葉づかいにまとめてよい」） */
  summaryStyle: { style: string | null; urgency: string | null; at: string | null } | null;
  /** 決め手の残り（決まった計算・新しい順）・前回のブレインが読んだ決め手の残りと状態（2026-10-09） */
  gaps: DecideGap[];
  prevBrain: { state: string | null; hesitation: string | null; gap: BrainGap | null };
  /** 2026-12-01 作業員A: MINDSET_FRESH_READ=on の時の気持ちの読み直しの注記（off は空・無い） */
  freshMood?: string;
  /** 2026-11-11 作業員14: 【直前のこちらの誘導】の注記（TURN_READ=on の時だけ・候補の語だけ・判断はブレイン）。それ以外は空文字 */
  prevLead?: string;
  /** 今のお客様の連投（最後の束）の文 */
  lastCustomerTurn: string;
};

async function loadCustomerSide(conversationId: string, now: number): Promise<{ desiredMoveInMs: number | null; summaryStyle: MemoBundle["summaryStyle"] }> {
  try {
    const { data: conv } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
    const pcid = (conv as { property_customer_id?: string | null } | null)?.property_customer_id;
    if (!pcid) return { desiredMoveInMs: null, summaryStyle: null };
    const { data: pc } = await supabase.from("property_customers").select("move_in_time, ai_summary_json, ai_summary_at, updated_at, created_at").eq("id", pcid).maybeSingle();
    const r = pc as { move_in_time?: string | null; ai_summary_json?: { style?: unknown; urgency?: unknown } | null; ai_summary_at?: string | null; updated_at?: string | null; created_at?: string | null } | null;
    const { resolveMoveInStart, resolveConditionMoveIn, conditionMoveInUnifiedOn } = await import("@/app/lib/contact-promise");
    // 2026-11-03 CONDITION_MOVE_IN_UNIFIED=on: 条件を最後に直した時から読む・過ぎた月は入居の希望を無い物とする（旧は今日から読む＝過ぎた月が来年に回る）
    let setAt: string | null = null;
    if (r?.move_in_time && conditionMoveInUnifiedOn()) {
      const { data: h } = await supabase.from("property_condition_history").select("created_at").eq("property_customer_id", pcid).eq("changed_field", "move_in_time").order("created_at", { ascending: false }).limit(1).maybeSingle();
      setAt = ((h as { created_at?: string } | null)?.created_at ?? r.updated_at ?? r.created_at ?? null) as string | null;
    }
    const mv = !r?.move_in_time ? null : conditionMoveInUnifiedOn() ? ((c) => (c.kind === "future" ? c.start : null))(resolveConditionMoveIn(r.move_in_time, { nowIso: new Date(now).toISOString(), setAtIso: setAt })) : resolveMoveInStart(r.move_in_time, now);
    const st = typeof r?.ai_summary_json?.style === "string" ? r.ai_summary_json.style : null;
    const ug = typeof r?.ai_summary_json?.urgency === "string" ? r.ai_summary_json.urgency : null;
    const ymdMs = mv ? Date.UTC(mv.ymd.y, mv.ymd.m - 1, mv.ymd.d) - 9 * 3600_000 : null;
    const style = st && st !== "普通" ? st : null, urgency = ug && ug !== "未確認" ? ug : null;
    return { desiredMoveInMs: ymdMs, summaryStyle: style || urgency ? { style, urgency, at: r?.ai_summary_at ?? null } : null };
  } catch { return { desiredMoveInMs: null, summaryStyle: null }; }
}

/** 言葉づかい・時期感（AI の要約）。返信と画面だけ（ブレインは【顧客プロファイル】で同じ値を読んでいる） */
function summaryStyleText(s: MemoBundle["summaryStyle"]): string {
  if (!s) return "";
  return [s.style ? `文体 ${s.style}` : "", s.urgency ? `引越しの時期感 ${s.urgency}` : ""].filter(Boolean).join("・");
}

export async function loadMemoBundle(conversationId: string, o: { nowMs?: number } = {}): Promise<MemoBundle> {
  const now = o.nowMs ?? Date.now();
  const sinceIso = new Date(now - MEMO_WINDOW_DAYS * DAY).toISOString();
  const [memo, msgs, prev, side] = await Promise.all([
    loadCustomerMemo(conversationId),
    loadMessages(conversationId, sinceIso),
    loadPrevBrain(conversationId, new Date(now).toISOString()).catch(() => ({ emotions: [] as string[], state: null, hesitation: null, gap: null })),
    loadCustomerSide(conversationId, now),
  ]);
  const prevEmotions = moodFlowEnabled() ? prev.emotions : [];
  const gaps = decideGapEnabled() ? readDecideGaps(msgs.filter((m) => !applicationMaterialReasonSafe(m.text)), { nowMs: now, closingReads: (t) => readClosingGaps(t) }) : [];
  let k = msgs.length; while (k - 1 >= 0 && msgs[k - 1].sender === "customer") k--;
  const lastCustomerTurn = msgs.slice(k).map((m) => String(m.text ?? "")).join("\n");
  const money = paymentTimingEnabled() ? extractMoneyReady(msgs.filter((m) => m.sender === "customer").map((m) => ({ text: m.text, createdAt: m.createdAt })), now) : null;
  // 今の番（お客様の連投）より前のこちらの送信だけを「もう伝えた」に数える＝今の番の後に作る下書きは含めない
  const prevLead = turnReadMode() === "on" ? buildPrevLeadNote(msgs.filter((m) => !applicationMaterialReasonSafe(m.text))) : "";
  // 2026-12-01 作業員A（棚卸し info-kind-1112 の作り直し・MINDSET_FRESH_READ 既定 off）: on の時だけ気持ちの流れの注記を読み直し（今の一通とこちらの直前の送信・開いている約束と口にした不安だけ）に替える
  const freshMood = mindsetFreshReadEnabled() ? buildFreshMoodNote({ flow: moodFlowEnabled() ? resolveMoodFlow(msgs) : null, msgs, lastCustomerTurn }) : "";
  return { prevLead, freshMood, memo, told: summarizeTold(msgs), mood: moodFlowEnabled() ? resolveMoodFlow(msgs) : null, prevEmotions, money, desiredMoveInMs: side.desiredMoveInMs, summaryStyle: side.summaryStyle, gaps, prevBrain: { state: prev.state, hesitation: prev.hesitation, gap: prev.gap }, lastCustomerTurn };
}

/** ブレインの毎回変わる並びに足す注記（メモ＋気持ちの流れ）。何も無ければ空文字 */
export async function customerMemoNoteFor(conversationId: string, o: { scene?: string | null; nowMs?: number; customerName?: string | null } = {}): Promise<{ note: string; memoChars: number; moodChars: number; items: number; pay: (ApplyPlan & { core: string }) | null }> {
  const now = o.nowMs ?? Date.now();
  const b = await loadMemoBundle(conversationId, { nowMs: now });
  // 2026-10-28 台帳から写した行（ledger:）はブレインには台帳の結び付けで渡す＝メモの注記では省く（二重にしない・SENT_LEDGER_BIND が on の時）
  const noteMemo = sentLedgerBindEnabled() ? { ...forNote(b.memo), items: forNote(b.memo).items.filter((x) => !isLedgerMemoItem(x)) } : forNote(b.memo);
  const memoNote = customerMemoEnabled() ? buildCustomerMemoNote({ memo: noteMemo, told: b.told, scene: o.scene, nowMs: now }) : "";
  // 2026-11-11 作業員14: TURN_READ=on の時、お礼・了承だけの一通では前回までの気持ちを渡さない（持ち越しの直し・KB 542e92c9）
  const ackNoCarry = turnReadMode() === "on" && isAckOnlyTurn(b.lastCustomerTurn);
  const moodNote = b.freshMood ? b.freshMood.trim() : moodFlowEnabled() ? buildMoodFlowNote(b.mood, { prevEmotions: b.prevEmotions, ackOnly: ackNoCarry }).trim() : "";
  const payNote = buildPaymentTimingNote(b.money, { nowMs: now, desiredMoveInMs: b.desiredMoveInMs, scene: o.scene, customerName: o.customerName });
  // 10/08 A/B の判断（ブレインが B の時に申込へを外す・返信の方向に使う）。条件の場面では出さない（注記と同じ）
  const plan = payNote && b.money ? planApplyTiming({ moneyDayMs: b.money.fromDayMs, nowMs: now, desiredMoveInMs: b.desiredMoveInMs }) : null;
  const pay = plan ? { ...plan, core: paymentTimingCoreText(plan, o.customerName) } : null;
  const gapNote = buildDecideGapNote({ gaps: b.gaps, brainGap: b.prevBrain.gap, hesitation: hesitationKindOf(b.lastCustomerTurn) });
  // 状態×一手→反応の表（2026-10-09 竹内さん「テストで動かす」）: 既定は影（ログだけ）・MINDSET_MOVE_TABLE=on で渡す。状態は前回のブレインの状態（今回の状態はこの判断で決まる）
  const mode = moveTableMode();
  const moveNote = mode !== "off" ? buildMoveTableNote(b.prevBrain.state) : "";
  if (moveNote) console.log(JSON.stringify({ tag: "brain:mindset-move-table", conversationId, mode, state: b.prevBrain.state, chars: moveNote.length }));
  if (gapNote) console.log(JSON.stringify({ tag: "brain:decide-gap", conversationId, gaps: b.gaps.slice(0, 3).map((g) => `${g.point}:${g.solve}${g.conditional ? ":cond" : ""}`), brainGap: b.prevBrain.gap ? `${b.prevBrain.gap.point}:${b.prevBrain.gap.solve}` : null }));
  // 2026-12-10（電話の内容・STAFF_CHECK_NOTE_MATERIAL 既定 off）: スタッフが入れた電話の内容（伏せて・14日・3件）
  const callNoteNote = maskedCallNoteMaterial(callNotesFromMemo(b.memo.items), { nowMs: now, names: [o.customerName] });
  if (callNoteNote) console.log(JSON.stringify({ tag: "brain:staff-call-note", conversationId, chars: callNoteNote.length }));
  return { note: [callNoteNote, memoNote, moodNote, payNote, gapNote, mode === "on" ? moveNote : "", b.prevLead ?? ""].filter(Boolean).join("\n\n"), memoChars: memoNote.length, moodChars: moodNote.length + payNote.length, items: b.memo.items.filter((x) => !x.retiredAt).length, pay };
}

/** 画面用（行・気持ちの見立て） */
/**
 * 2026-10-16 竹内悠馬「背景の読みを画面のメモ欄に1行で」: ブレインの答える前の整理（turn_contract.background）をメモの帯に出す（読むだけ・LLM なし）。
 *   今のお客様の発言より古い判断（analyzed_msg_ts が最後のお客様の通より前）は出さない。戻す NEXT_PUBLIC_TURN_BACKGROUND_MEMO=off（画面）
 */
export async function loadTurnBackground(conversationId: string): Promise<{ text: string; at: string | null } | null> {
  try {
    const { data } = await supabase.from("conversations").select("suggested_aix_meta").eq("id", conversationId).maybeSingle();
    const meta = (data?.suggested_aix_meta ?? null) as { turn_contract?: { background?: unknown } | null; analyzed_msg_ts?: string | null; analyzed_at?: string | null } | null;
    const text = typeof meta?.turn_contract?.background === "string" ? meta.turn_contract.background.trim() : "";
    if (!text) return null;
    const { data: last } = await supabase.from("messages").select("created_at").eq("conversation_id", conversationId).eq("sender", "customer").order("created_at", { ascending: false }).limit(1);
    const lastAt = (last ?? [])[0]?.created_at as string | undefined;
    const at = meta?.analyzed_msg_ts ?? null;
    if (lastAt && at && Date.parse(at) + 1000 < Date.parse(lastAt)) return null;
    return { text: text.slice(0, 90), at: meta?.analyzed_at ?? at };
  } catch { return null; }
}

export async function customerMemoView(conversationId: string): Promise<{ rows: MemoViewRow[]; mood: { hint: string; changes: string[]; prevEmotions: string[] } | null; llmAt: string | null; background?: { text: string; at: string | null } | null }> {
  const now = Date.now();
  const [b, background] = await Promise.all([loadMemoBundle(conversationId, { nowMs: now }), loadTurnBackground(conversationId)]);
  return {
    background,
    rows: [
      ...memoViewRows({ memo: withoutReapplyItem(b.memo), told: b.told, nowMs: now }),
      ...(summaryStyleText(b.summaryStyle) ? [{ id: "summary:style", kind: "style" as const, label: "言葉づかい", text: summaryStyleText(b.summaryStyle), source: `AI の要約${b.summaryStyle?.at ? ` ${mdOf(b.summaryStyle.at)}` : ""}`, origin: "rule" as const, locked: false }] : []),
      ...b.gaps.slice(0, 3).map((g, i) => ({ id: `rule:gap:${i}`, kind: "decide_gap" as const, label: "決め手の残り", text: decideGapLine(g), source: `${g.at ? mdOf(g.at) : ""} お客様「${g.quote}」`, origin: "rule" as const, locked: false })),
      ...(b.money ? [{ id: "rule:money", kind: "circumstance" as const, label: "お金の時期", text: `${mdOf(new Date(b.money.fromDayMs).toISOString())} 以降に用意`, source: `${mdOf(b.money.saidAt)} お客様「${b.money.quote.slice(0, 30)}」`, origin: "rule" as const, locked: false }] : []),
    ],
    mood: b.mood ? { hint: b.mood.hint, changes: b.mood.changes, prevEmotions: b.prevEmotions } : null,
    llmAt: b.memo.llmAt ?? null,
  };
}

const newId = (p: string) => `${p}-${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-3)}`;

/** スタッフの手の直し（追加・直す・外す・決まった計算の行を外す／戻す）。手で付けた・直した行は locked */
export async function applyStaffMemoEdit(conversationId: string, edit: { op: "add"; kind: MemoKind; text: string } | { op: "update"; id: string; text: string } | { op: "retire"; id: string; reason?: string } | { op: "hide_rule"; id: string } | { op: "unhide_rule"; id: string }): Promise<{ ok: boolean; error?: string }> {
  const memo = await loadCustomerMemo(conversationId);
  const nowIso = new Date().toISOString();
  let next: StoredMemo = memo;
  if (edit.op === "hide_rule" || edit.op === "unhide_rule") {
    if (!/^told:/.test(edit.id)) return { ok: false, error: "決まった計算の行ではない" };
    const set = new Set(memo.hiddenRuleIds); if (edit.op === "hide_rule") set.add(edit.id); else set.delete(edit.id);
    next = { ...memo, hiddenRuleIds: [...set] };
  } else {
    const op: MemoOp = edit.op === "add" ? { op: "add", kind: edit.kind, text: edit.text, at: nowIso, by: "staff", certainty: "sure", ttlDays: null }
      : edit.op === "update" ? { op: "update", id: edit.id, text: edit.text } : { op: "retire", id: edit.id, reason: edit.reason ?? "スタッフが外した" };
    const r = applyMemoOps(memo, [op], { origin: "staff", nowIso, newId: () => newId("s") });
    if (!r.applied) return { ok: false, error: "当てられない（同じ中身がある・行が無い）" };
    next = r.memo;
  }
  return { ok: await saveCustomerMemo(conversationId, next) };
}
export { toldRuleId };

/**
 * 2026-12-10 竹内さんの決定（電話の後はスタッフが内容を入れる）: 画面の「📞 電話の内容を入れる」の保存。
 *   お客様のメモの1行（id=callnote:…・kind=call・locked）。入れた人＝端末の書き手（staff_devices.writer）・時刻＝sourceAt。
 *   メモの注記と DeepSeek の読み取りには出さない（withoutCallNotes）。材料は STAFF_CHECK_NOTE_MATERIAL（既定 off）の時だけ
 */
export async function addStaffCallNote(conversationId: string, input: CallNoteInput, by: string | null): Promise<{ ok: boolean; error?: string; id?: string; at?: string }> {
  const n = normalizeCallNoteInput(input);
  if (!n) return { ok: false, error: "結果の文が空" };
  const memo = await loadCustomerMemo(conversationId);
  const nowIso = new Date().toISOString();
  const text = composeCallNoteText(n);
  // 同じ中身を10分の中で二重に保存しない（二度押し）
  if (memo.items.some((x) => isCallNoteId(x.id) && !x.retiredAt && x.text === text && Date.now() - Date.parse(x.sourceAt ?? x.updatedAt) < 10 * 60_000)) return { ok: false, error: "同じ中身がある" };
  const id = `${CALL_NOTE_ID_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const items = [...memo.items, {
    id, kind: "call" as const, text, property: n.property, sourceAt: nowIso, sourceQuote: null,
    sourceBy: "staff" as const, certainty: "sure" as const, expiresAt: null, origin: "staff" as const, locked: true, retiredAt: null, updatedAt: nowIso,
    object: n.object, by,
  }];
  const ok = await saveCustomerMemo(conversationId, { ...memo, items });
  return ok ? { ok, id, at: nowIso } : { ok, error: "保存できない" };
}

/** 電話の内容（F の札 check-tag の LedgerInput.callNotes に渡す形 { at, text, object?, propertyName? }・新しい順）。読めない時は空
 *  12/10 昼から callnote: の行に加え、AIX【電話終了後】でスタッフが入れた kind=call の行も読む（入口を電話終了後の1つにした・staffCallNotesFromMemo） */
export async function loadStaffCallNotes(conversationId: string): Promise<StaffCallNote[]> {
  try { return staffCallNotesFromMemo((await loadCustomerMemo(conversationId)).items); } catch { return []; }
}

/**
 * 2026-10-21 竹内さんの決定（c2909936）: 申込から戻った理由をスタッフが選ぶ（理由不明の時・読み違いの時）。メモの1行（id=REAPPLY_MEMO_ID・手で付けた印＝locked）に置く。
 *   pattern=null で外す（自動の読み取りに戻す）。表は customer_memos（新しい表・列は作らない）
 */
export async function setReapplyPatternMemo(conversationId: string, pattern: ReturnPattern | null): Promise<{ ok: boolean }> {
  const memo = await loadCustomerMemo(conversationId);
  const nowIso = new Date().toISOString();
  const rest = memo.items.filter((x) => x.id !== REAPPLY_MEMO_ID);
  const items = pattern === null ? rest : [...rest, {
    id: REAPPLY_MEMO_ID, kind: "circumstance" as const, text: reapplyMemoText(pattern), property: null, sourceAt: nowIso, sourceQuote: null,
    sourceBy: "staff" as const, certainty: "sure" as const, expiresAt: null, origin: "staff" as const, locked: true, retiredAt: null, updatedAt: nowIso,
  }];
  return { ok: await saveCustomerMemo(conversationId, { ...memo, items }) };
}

/**
 * 2026-10-21 竹内さんの決定（ec4d5990）: 2番手で申込中（並行で探す）をスタッフが選ぶ（自動の読み違いを直す）。メモの1行（id=PARALLEL_MEMO_ID・手で付けた印）。
 *   on=true（並行で探している）／false（違う）／null（外して自動の読みに戻す）
 */
export async function setParallelSecondMemo(conversationId: string, on: boolean | null): Promise<{ ok: boolean }> {
  const memo = await loadCustomerMemo(conversationId);
  const nowIso = new Date().toISOString();
  const rest = memo.items.filter((x) => x.id !== PARALLEL_MEMO_ID);
  const items = on === null ? rest : [...rest, {
    id: PARALLEL_MEMO_ID, kind: "circumstance" as const, text: on ? PARALLEL_MEMO_ON : PARALLEL_MEMO_OFF, property: null, sourceAt: nowIso, sourceQuote: null,
    sourceBy: "staff" as const, certainty: "sure" as const, expiresAt: null, origin: "staff" as const, locked: true, retiredAt: null, updatedAt: nowIso,
  }];
  return { ok: await saveCustomerMemo(conversationId, { ...memo, items }) };
}

/**
 * 2026-10-28 竹内さん「送った事でも重要な事はメモに残す」: 台帳（sent_facts）とこちらの文から、金額・期日・条件との違い・確認の結果・断った事を
 *   決まった手順でメモに写す（ledger-memo.ts・LLM なし）。LEDGER_MEMO_SYNC=on（既定 off）。申込以降・グループは写さない。失敗しても投げない。
 */
export async function syncLedgerMemo(conversationId: string): Promise<{ added: number; reason?: string }> {
  if (!ledgerMemoSyncEnabled()) return { added: 0, reason: "off" };
  try {
    const { data: conv } = await supabase.from("conversations").select("status, line_source_type").eq("id", conversationId).maybeSingle();
    const c = conv as { status?: string | null; line_source_type?: string | null } | null;
    if (!c || isPostApplyStatus(c.status) || c.line_source_type === "group") return { added: 0, reason: "out_of_scope" };
    const now = Date.now();
    const sinceIso = new Date(now - MEMO_WINDOW_DAYS * DAY).toISOString();
    const [{ data: facts }, msgs, memo] = await Promise.all([
      supabase.from("sent_facts").select("kind, status, sent_at, detail, evidence").eq("conversation_id", conversationId).gte("sent_at", sinceIso).order("sent_at", { ascending: false }).limit(200),
      loadMessages(conversationId, sinceIso, 200),
      loadCustomerMemo(conversationId),
    ]);
    const ledger: LedgerLike[] = ((facts ?? []) as Array<{ kind: string; status: string; sent_at: string; detail: LedgerLike["detail"]; evidence: string | null }>).map((r) => ({ kind: r.kind, status: r.status, at: r.sent_at, evidence: r.evidence, detail: r.detail }));
    const staff = msgs.filter((m) => m.sender !== "customer" && !!String(m.text ?? "").trim() && !applicationMaterialReason(String(m.text ?? "")));
    const items = [...itemsFromLedger(ledger), ...staff.flatMap((m) => explainedItemsOf(String(m.text ?? ""), m.createdAt))];
    const nowIso = new Date(now).toISOString();
    const add = ledgerMemoItems({ items, staffTexts: staff.map((m) => ({ text: String(m.text ?? ""), at: m.createdAt })), nowIso });
    const merged = mergeLedgerMemo(memo, add, nowIso);
    if (!merged) return { added: 0 };
    const ok = await saveCustomerMemo(conversationId, merged);
    const added = merged.items.length - memo.items.length;
    console.log(JSON.stringify({ tag: "customer-memo:ledger-sync", conversationId, added, ok }));
    return { added: ok ? added : 0 };
  } catch (e) {
    console.warn("[customer-memo] ledger sync failed:", conversationId, e instanceof Error ? e.message : String(e));
    return { added: 0, reason: "error" };
  }
}

export function customerMemoLlmEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return customerMemoEnabled(env) && (env.CUSTOMER_MEMO_LLM ?? "").trim().toLowerCase() !== "off";
}

const inFlight = new Set<string>();

/**
 * 前回読んだ所より後の新しい通だけ DeepSeek で読み、差分を当てて保存する（ブレインの後に after で呼ぶ）。
 * お客様の新しい発言が無い・申込以降・鍵が無い時は何もしない。失敗しても投げない。
 */
export async function refreshCustomerMemoLlm(conversationId: string): Promise<{ called: boolean; applied: number; reason?: string }> {
  if (!customerMemoLlmEnabled()) return { called: false, applied: 0, reason: "off" };
  if (!(process.env.DEEPSEEK_API_KEY ?? "").trim()) return { called: false, applied: 0, reason: "no_key" };
  if (inFlight.has(conversationId)) return { called: false, applied: 0, reason: "in_flight" };
  inFlight.add(conversationId);
  try {
    const { data: conv } = await supabase.from("conversations").select("id, status, customer_name, line_source_type").eq("id", conversationId).maybeSingle();
    const c = conv as { status?: string | null; customer_name?: string | null; line_source_type?: string | null } | null;
    if (!c) return { called: false, applied: 0, reason: "no_conv" };
    if (isPostApplyStatus(c.status) || c.line_source_type === "group") return { called: false, applied: 0, reason: "out_of_scope" };
    const memo = await loadCustomerMemo(conversationId);
    const now = Date.now();
    const sinceIso = memo.llmWatermark && Date.parse(memo.llmWatermark) > now - MEMO_WINDOW_DAYS * DAY ? memo.llmWatermark : new Date(now - MEMO_WINDOW_DAYS * DAY).toISOString();
    let msgs = (await loadMessages(conversationId, sinceIso, 200)).filter((m) => !memo.llmWatermark || Date.parse(m.createdAt) > Date.parse(memo.llmWatermark));
    // 申込の記録の後に戻した会話は、戻した時刻より後の通だけ（申込中＝null は読まない）
    const cutoff = await loadDeepseekCutoff(supabase as never, conversationId);
    if (cutoff === null) return { called: false, applied: 0, reason: "post_apply" };
    msgs = filterAfterCutoff(msgs, (m) => m.createdAt, cutoff);
    if (!msgs.some((m) => m.sender === "customer")) return { called: false, applied: 0, reason: "no_new_customer_msg" };
    msgs = msgs.slice(-MEMO_LLM_MAX_MSGS);
    // 2026-10-20 竹内「個人情報が絡む部分はかならずクロードにする」: ここは必ず DeepSeek（Claude の読み取りの道は無い）なので、
    //   審査の事情（夜の仕事・外国籍・保証人の事情・他人の名義・滞納 等・screening-sensitive.ts）が送る通か会話に出ていれば LLM で読まない。
    //   水位は進めない（決まった計算の行・スタッフの手の行は今まで通り）。読めなければ読まない側。戻す SCREENING_PII_CLAUDE=off
    if (screeningPiiClaudeEnabled()) {
      let hit: ScreeningSensitiveHit | null = screeningSensitiveInMessages(msgs.map((m) => ({ sender: m.sender, text: m.text ?? null })));
      if (!hit) { try { hit = await loadScreeningSensitive(supabase as never, conversationId); } catch { hit = { category: "職業（夜の仕事・無職 等）", word: "(読めない)" }; } }
      if (hit) {
        console.log(JSON.stringify({ tag: "customer-memo:skip-screening-sensitive", conversationId, category: hit.category }));
        return { called: false, applied: 0, reason: "screening_sensitive" };
      }
    }
    const lastAt = msgs[msgs.length - 1].createdAt;
    // 2026-10-20 決定 209b9a92: ここは必ず DeepSeek。表示名だけでなく、当事者の呼び名・登録名・他のお客様の呼び名も伏せる
    const altMask = await loadAltNameMask(conversationId, [c.customer_name]);
    const sendMsgs = memoLlmMessages(msgs, [c.customer_name], (s) => maskPIIForAlt(s, altMask));
    if (!sendMsgs.some((m) => m.sender === "customer")) {
      await saveCustomerMemo(conversationId, { ...memo, llmWatermark: lastAt });
      return { called: false, applied: 0, reason: "only_documents" };
    }
    const { callDeepSeekRead } = await import("@/app/lib/vision-alt-provider");
    // 今のメモも線より後に作った行だけ見せる（線より前＝申込中の中身から作った行は渡さない）
    // 申込から戻った理由の行（スタッフが選ぶ・審査の結果）は DeepSeek に見せない（2026-10-21 確かめ役）
    const memoForLlm0 = { ...memo, items: filterAfterCutoff(withoutCallNotes(withoutReapplyItem(memo)).items, (x) => x.sourceAt ?? x.updatedAt, cutoff) };
    // 2026-12-10 統括役: 電話の記録（kind=call）・スタッフの手書きの行は伏せた写しを渡す（保存する行は変えない・MEMO_LLM_STAFF_MASK=off で戻す）
    const memoForLlm = memoLlmStaffMaskOn() ? maskStaffItemsForLlm(memoForLlm0, (s) => maskPIIForAlt(s, altMask)) : memoForLlm0;
    const user = buildMemoLlmUser({ memo: memoForLlm, nowMs: now, msgs: sendMsgs });
    const read = await callDeepSeekRead(MEMO_LLM_SYSTEM, user, { maxTokens: 900, timeoutMs: 40_000 }, (t) => parseMemoLlmOutput(t));
    for (const a of read.attempts) {
      void import("@/app/lib/llm-usage-recorder").then(({ recordAltUsage }) => recordAltUsage({
        model: a.res?.model ?? "deepseek-flash", action: "customer_memo", conversationId,
        usage: { input_tokens: Math.max(0, (a.res?.usage.input ?? 0) - (a.res?.usage.cacheHit ?? 0)), output_tokens: a.res?.usage.output ?? 0, cache_read_input_tokens: a.res?.usage.cacheHit ?? 0 },
        status: a.res ? 200 : 0, errorType: a.ok ? null : (a.res ? "empty_or_unparsable" : "no_response"),
        durationMs: a.ms, sysHead: `【お客様のメモ${a.retry ? "・読み直し" : ""}】${CUSTOMER_MEMO_VERSION}`, sysKeyFull: null, maxTokens: 900,
      })).catch(() => {});
    }
    if (!read.value) return { called: true, applied: 0, reason: "unparsable" }; // 水位は進めない＝次の回で読み直す
    const resolved = resolveOpSources(read.value, sendMsgs);
    const r = applyMemoOps(memo, resolved.ops, { origin: "llm", nowIso: new Date().toISOString(), newId: () => newId("l") });
    await saveCustomerMemo(conversationId, { ...r.memo, llmWatermark: lastAt, llmAt: new Date().toISOString() });
    console.log(JSON.stringify({ tag: "customer-memo:llm", conversationId, msgs: sendMsgs.length, ops: read.value.length, dropped: resolved.dropped.map((d) => d.why), applied: r.applied, refused: r.refused }));
    return { called: true, applied: r.applied };
  } catch (e) {
    console.warn("[customer-memo] refresh failed:", conversationId, e instanceof Error ? e.message : String(e));
    return { called: false, applied: 0, reason: "error" };
  } finally { inFlight.delete(conversationId); }
}

/**
 * 返信の下書き（DeepSeek）に渡す注記。DeepSeek に渡してよい線より後に作った行だけ（線より前＝申込中の中身から作った行は渡さない）・申込中は空。
 * ブレインと同じ形（場面で要る種類・もう伝えた事は種類の名前だけ・気持ちの流れ）。
 */
export async function customerMemoReplyNoteFor(conversationId: string, o: { scene?: string | null; nowMs?: number } = {}): Promise<string> {
  if (!customerMemoEnabled()) return "";
  const now = o.nowMs ?? Date.now();
  const cutoff = await loadDeepseekCutoff(supabase as never, conversationId);
  if (cutoff === null) return "";
  const b = await loadMemoBundle(conversationId, { nowMs: now });
  const memo = { ...b.memo, items: filterAfterCutoff(b.memo.items, (x) => x.sourceAt ?? x.updatedAt, cutoff) };
  const memoNote = buildCustomerMemoNote({ memo: forNote(memo), told: b.told, scene: o.scene, nowMs: now, maxItems: 6 });
  const moodNote = b.freshMood ? b.freshMood.trim() : moodFlowEnabled() ? buildMoodFlowNote(b.mood, { prevEmotions: b.prevEmotions }).trim() : "";
  const payNote = buildPaymentTimingNote(b.money, { nowMs: now, desiredMoveInMs: b.desiredMoveInMs, scene: o.scene });
  const style = summaryStyleText(b.summaryStyle);
  // 決め手の残り（線より後の発言の物だけ）
  const gapsAfter = cutoff ? b.gaps.filter((g) => !g.at || Date.parse(g.at) > Date.parse(String(cutoff))) : b.gaps;
  const gapNote = buildDecideGapNote({ gaps: gapsAfter, brainGap: b.prevBrain.gap, hesitation: null });
  // 今の状態で竹内さんが足している1行の率（返信の番の直前のブレインの状態＝今回の判断）。既定 on・MINDSET_REPLY_LINES=off で戻す
  const linesNote = buildMindsetReplyLinesNote(b.prevBrain.state, b.prevBrain.hesitation);
  // 2026-12-10（電話の内容・STAFF_CHECK_NOTE_MATERIAL 既定 off）: DeepSeek に渡してよい線より後に入れた物だけ・伏せて
  const callNoteNote = maskedCallNoteMaterial(callNotesFromMemo(b.memo.items), { nowMs: now, after: cutoff ? String(cutoff) : null });
  if (callNoteNote) console.log(JSON.stringify({ tag: "writer:staff-call-note", conversationId, chars: callNoteNote.length }));
  return [callNoteNote, memoNote, style ?`【お客様の言葉づかい（AI の要約）】\n- ${style}` : "", moodNote, payNote, gapNote, linesNote].filter(Boolean).join("\n\n");
}

/** AIX【申込へ】の文に添える一文（A の時だけ・B は null）。お金の用意の時期が分かっている会話だけ */
export async function paymentPlanFor(conversationId: string, customerName?: string | null): Promise<(ApplyPlan & { core: string }) | null> {
  if (!paymentTimingEnabled()) return null;
  const b = await loadMemoBundle(conversationId);
  if (!b.money) return null;
  const plan = planApplyTiming({ moneyDayMs: b.money.fromDayMs, nowMs: Date.now(), desiredMoveInMs: b.desiredMoveInMs });
  return { ...plan, core: paymentTimingCoreText(plan, customerName) };
}
