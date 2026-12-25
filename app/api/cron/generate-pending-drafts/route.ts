import { NextRequest, NextResponse } from "next/server";
import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { runBrainWithFollowups } from "@/app/lib/brain-attention-server";
import { manYen } from "@/app/lib/man-yen";
import { createClient } from "@supabase/supabase-js";
import { detectPlaceholders } from "@/app/lib/validate-reply";
import { stripStreamTrailers } from "@/app/lib/draft-text";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";
import { runBrainAndNotify, type BrainGateSnapshot } from "@/app/lib/brain-core";
// 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から」: 夜の見送りの判定（純関数・入口で止める）
import { decideNightDeferNow } from "@/app/lib/brain-night-defer";
import { newerCustomerMessageAfter, revertDraftIfSupersededAfterSave, SUPERSEDED_DRAFT_UPDATE } from "@/app/lib/draft-supersede";
import { BRAIN_FRESHNESS_TOLERANCE_MS } from "@/app/lib/brain-meta-restore";
import { DRAFT_SKIP_STATUSES, AIX_SKIP_TYPES, firstReplyStateOrNull, staffHasEngaged } from "@/app/lib/conversation-status";
import { loadPostApplyFacts, resolvePostApply, postApplyDraftSkip } from "@/app/lib/post-apply";
import { MSG_SEP } from "@/app/lib/reply-context";
import { staleDayDraftClearEnabled, isStaleRelativeDayDraft } from "@/app/lib/stale-day-draft";
import { viewingCloseExpireOn, isExpiredViewingCloseDraft } from "@/app/lib/viewing-ack-date-close"; // 2026-12-15 作業員W1（VIEWING_CLOSE_EXPIRE・既定 off）
import { runWithSwitchStage, loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage";
import type { RolloutOverride } from "@/app/lib/rollout";
import { jstDayStartMs } from "@/app/lib/jst-date";
// 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d・GREETING_OVERNIGHT_CONTINUATION 既定 off）: 一晩空いた続きの番の下書きに送る前の時刻で挨拶を足す
import { greetingOvernightContinuationOn, overnightContinuation, overnightGreetingFixup } from "@/app/lib/greeting";
import { isDraftSentinel } from "@/app/lib/draft-text";
import { resolveAddressNameForConversation } from "@/app/lib/address-name-server";

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverSupabaseKey()!,
  );
}

export const maxDuration = 300;

const PER_CONV_TIMEOUT_MS = 120_000; // generate-reply Step1(45s)+Step2(45s)+余裕=120s
const TIME_BUDGET_MS = 240_000; // maxDuration300sの80%を処理に使う

// スキップ対象ステータスは conversation-status.ts に集約
// （旧ローカル定義は lost/approved が欠落しており bg-async と食い違っていた）

const STATUS_ALIAS: Record<string, string> = {
  first_reply:             "hearing",
  condition_hearing:       "hearing",
  property_search:         "hearing",
  property_recommendation: "proposing",
  viewing:                 "proposing",
  estimate_request:        "proposing",
  availability_check:      "proposing",
  application:             "applying",
  screening:               "applying",
  contract:                "applying",
};

// メッセージ基準の重複防止（旧: 時刻固定5分cooldownは廃止）
// 「どのメッセージ（draft_pending_at / orphanedはupdated_at）まで生成試行済みか」を会話ごとに記録し、
// 記録済みマーカー以下ならスキップ、新しい顧客メッセージが来てマーカーが進めば即座に再生成対象にする。
// インメモリ・ベストエフォート（インスタンス再起動でリセットされるが、①はdraft_pending_atクリア・②はai_draft有無がDB側の防波堤）。
const MARKER_RETENTION_MS = 24 * 60 * 60 * 1000; // 記録の保持期限（メモリ肥大防止のみが目的）
const attemptedMarkers = new Map<string, { markerMs: number; recordedAt: number }>(); // convId -> 生成試行済みメッセージマーカー

// 孤立サロゲート（LINE絵文字等）をU+FFFDに置換してAnthropicへのHTTP 400を防止
function sanitizeSurrogates(s: string): string {
  return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�");
}

function pruneAttemptedMarkers() {
  const cutoff = Date.now() - MARKER_RETENTION_MS;
  for (const [id, rec] of attemptedMarkers) {
    if (rec.recordedAt < cutoff) attemptedMarkers.delete(id);
  }
}

// 会話の「最新顧客メッセージ」を表すマーカー（ms）。pendingはdraft_pending_at、orphanedはupdated_atで代用
function markerOf(c: { draft_pending_at?: string | null; updated_at?: string | null }): number {
  const iso = c.draft_pending_at ?? c.updated_at;
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isNaN(ms) ? Date.now() : ms;
}

/** 前の日（JST）に作った日の言い方入りの下書きを消す（ai_draft が読んだ時のままの時だけ・作り直しは②の取りこぼし救済） */
async function clearStaleDayDrafts(db: ReturnType<typeof getDb>, stage?: { overrides: RolloutOverride[] }): Promise<number> {
  const now = Date.now();
  const dayStart = new Date(jstDayStartMs(now)).toISOString();
  const { data, error } = await db.from("conversations")
    .select("id, ai_draft, brain_analyzed_at, updated_at")
    .eq("last_sender", "customer")
    .not("ai_draft", "is", null)
    .lt("brain_analyzed_at", dayStart)
    .gte("updated_at", new Date(now - 7 * 86_400_000).toISOString())
    .not("status", "in", `(${[...DRAFT_SKIP_STATUSES].join(",")})`)
    .or("is_post_apply.is.null,is_post_apply.eq.false")
    .limit(200);
  if (error) { console.warn("[generate-pending-drafts] stale-day-draft query:", error.message); return 0; }
  let n = 0;
  for (const c of (data ?? []) as Array<{ id: string; ai_draft: string | null; brain_analyzed_at: string | null; updated_at: string | null }>) {
    if (!isStaleRelativeDayDraft(c.ai_draft, c.brain_analyzed_at, now)) continue;
    // 2026-12-06 作業員D: 会話ごとに段を読む（yuma・pct の段で会話 id で分かれる・off と all は今と同じ）
    if (stage && !runWithSwitchStage({ conversationId: c.id, overrides: stage.overrides, loadedAt: 0, fellBack: false }, () => staleDayDraftClearEnabled())) continue;
    const { error: uErr, count } = await db.from("conversations").update({ ai_draft: null }, { count: "exact" }).eq("id", c.id).eq("ai_draft", c.ai_draft as string);
    if (uErr) { console.warn("[generate-pending-drafts] stale-day-draft clear:", c.id, uErr.message); continue; }
    if (count) { n++; console.log("[generate-pending-drafts] stale-day-draft cleared:", c.id); }
  }
  return n;
}

/**
 * 2026-12-15 作業員W1（統括役の頼み・VIEWING_CLOSE_EXPIRE・既定 off）: 内覧の日付の締め（「本日何卒」「明日何卒」「12/5は何卒」）の下書きで、
 *   作った時に持たせた「いつまで正しいか」（ai_draft_check.viewing_close.valid_until）を過ぎた物を消す（作り直しは②の取りこぼし救済・本文は書き換えない）。
 *   STALE_DAY_DRAFT_CLEAR が効かない「同じ日の内覧が始まった後に本日何卒を送る」（30日で3番）を受け持つ。下書きにその締めが今も入っている時だけ（ai_draft が読んだ時のままの時だけ）
 */
async function clearExpiredViewingCloseDrafts(db: ReturnType<typeof getDb>, stage?: { overrides: RolloutOverride[] }): Promise<number> {
  const now = Date.now();
  const { data, error } = await db.from("conversations")
    .select("id, ai_draft, ai_draft_check")
    .eq("last_sender", "customer")
    .not("ai_draft", "is", null)
    .not("ai_draft_check->viewing_close", "is", null)
    .gte("updated_at", new Date(now - 7 * 86_400_000).toISOString())
    .not("status", "in", `(${[...DRAFT_SKIP_STATUSES].join(",")})`)
    .or("is_post_apply.is.null,is_post_apply.eq.false")
    .limit(200);
  if (error) { console.warn("[generate-pending-drafts] viewing-close-expire query:", error.message); return 0; }
  let n = 0;
  for (const c of (data ?? []) as Array<{ id: string; ai_draft: string | null; ai_draft_check: unknown }>) {
    if (!isExpiredViewingCloseDraft(c.ai_draft, c.ai_draft_check, now)) continue;
    if (stage && !runWithSwitchStage({ conversationId: c.id, overrides: stage.overrides, loadedAt: 0, fellBack: false }, () => viewingCloseExpireOn())) continue;
    const { error: uErr, count } = await db.from("conversations").update({ ai_draft: null }, { count: "exact" }).eq("id", c.id).eq("ai_draft", c.ai_draft as string);
    if (uErr) { console.warn("[generate-pending-drafts] viewing-close-expire clear:", c.id, uErr.message); continue; }
    if (count) { n++; console.log(JSON.stringify({ tag: "viewing-close-expire", conversationId: c.id, cleared: true })); }
  }
  return n;
}
/**
 * 2026-12-24 作業員W1（竹内さんの決め KB c6b63c7d「前の晩に作った下書きを翌朝送る時は、作った時刻ではなく送る時刻で決める」・GREETING_OVERNIGHT_CONTINUATION 既定 off）:
 *   前の晩・朝早くに作った挨拶の無い下書きが、今の時刻で一晩空いた続きの番になっていれば「〇〇さんお世話になっております！！」を足す（greeting.overnightGreetingFixup・足すだけ）。
 *   竹内さんの実送信: 前の日に続いていた会話へ翌朝返した12通のうち7通は、下書きが前の晩に作られたまま（作った時刻では挨拶なしが正しかった）。
 *   10分に1回・未返信の下書きのうち頭に挨拶の無い物だけ会話を読む。スタッフが画面で開いて15分以内の下書きは触らない。ai_draft が読んだ時のままの時だけ書く。
 *   夜（22時〜9時）はこの cron 自体が止まる＝9時前に送る番は、送る時の点検（check-reply が送る時刻で resolveGreeting を作り直す）の知らせだけ
 */
async function fixOvernightGreetingDrafts(db: ReturnType<typeof getDb>, stage?: { overrides: RolloutOverride[] }): Promise<number> {
  const now = Date.now();
  if (new Date(now).getUTCMinutes() % 10 !== 0) return 0;
  const { data, error } = await db.from("conversations")
    .select("id, ai_draft, ai_draft_shown_at, customer_name")
    .eq("last_sender", "customer")
    .not("ai_draft", "is", null)
    .gte("updated_at", new Date(now - 3 * 86_400_000).toISOString())
    .not("status", "in", `(${[...DRAFT_SKIP_STATUSES].join(",")})`)
    .or("is_post_apply.is.null,is_post_apply.eq.false")
    .limit(100);
  if (error) { console.warn("[generate-pending-drafts] overnight-greeting query:", error.message); return 0; }
  let n = 0;
  for (const c of (data ?? []) as Array<{ id: string; ai_draft: string | null; ai_draft_shown_at: string | null; customer_name: string | null }>) {
    const draft = String(c.ai_draft ?? "");
    if (!draft.trim() || isDraftSentinel(draft) || /お世話になっております|ご連絡遅くなり|はじめまして|初めまして/.test(draft.split("\n").slice(0, 3).join("\n"))) continue;
    if (c.ai_draft_shown_at && now - Date.parse(c.ai_draft_shown_at) < 15 * 60_000) continue;
    if (stage && !runWithSwitchStage({ conversationId: c.id, overrides: stage.overrides, loadedAt: 0, fellBack: false }, () => greetingOvernightContinuationOn())) continue;
    const { data: ms, error: mErr } = await db.from("messages").select("sender, text, created_at").eq("conversation_id", c.id).order("created_at", { ascending: false }).limit(30);
    if (mErr || !ms?.length) continue;
    const msgs = (ms as Array<{ sender: string; text: string | null; created_at: string }>).reverse().map((m) => ({ sender: m.sender === "customer" ? "customer" : "staff", text: m.text ?? "", createdAt: m.created_at }));
    if (!overnightContinuation(msgs, now)) continue;
    const addr = await resolveAddressNameForConversation(c.id, msgs, c.customer_name).catch(() => null);
    const r = overnightGreetingFixup(draft, msgs, now, addr?.name ? `${addr.name}さん` : "");
    if (!r.added) continue;
    const { error: uErr, count } = await db.from("conversations").update({ ai_draft: r.text }, { count: "exact" }).eq("id", c.id).eq("ai_draft", draft);
    if (uErr) { console.warn("[generate-pending-drafts] overnight-greeting update:", c.id, uErr.message); continue; }
    if (count) { n++; console.log(JSON.stringify({ tag: "overnight-greeting-fixup", conversationId: c.id, why: r.why })); }
  }
  return n;
}
// 60秒デバウンス経過済みの会話に対してまとめ下書き生成（毎分Cronから呼ばれる）
export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!cronSecret || auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return run();
}

async function run() {
  const runLogId = await startCronLog("generate-pending-drafts").catch(() => null);
  // 2026-09-24 竹内「22時〜9時のお客さんは分析せずに9時から分析する」: 夜は下書きの起点を止める（クエリの前に return・クレームもマーカーも残さない）。
  //   「エラーなしの0件」を静かに壊れる形にしないため reason を cron_run_logs に残す。9:00 から orphaned（updated_at 昇順＝届いた順）が拾う
  const nightDefer = decideNightDeferNow("cron");
  if (nightDefer.defer) {
    const until = new Date(nightDefer.until!).toISOString();
    await finishCronLog(runLogId, true, { processed: 0, skipped: 0, reason: "night_defer", until });
    return NextResponse.json({ ok: true, processed: 0, skipped: 0, reason: "night_defer", until });
  }
  const db = getDb();
  // 2026-10-28 竹内さん #4（愛実）: 前の日に作った「明日24日」「本日」の下書きは日が変わると意味が変わる → 消して、下の取りこぼし救済（②）で今日の日付で作り直す。
  //   何を送るか（当日の挨拶の AIX 等）は作り直しの時のブレインが決める（P0）。ここは古い下書きを出さないだけ。STALE_DAY_DRAFT_CLEAR=on（既定 off）
  // 2026-12-06 作業員D: 段階で読む（表に STALE_DAY_DRAFT_CLEAR の段がある時は会話ごとに読む・env の =on は今と同じ全部）
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き）: 段の表はここで1回だけ読み（読みは増やさない）、会話の輪で会話ごとに入れ物に入る（下の loopStage）
  const loopStage = await loadSwitchStageCtx(null);
  enterSwitchStage(loopStage);
  {
    const ov = loopStage.overrides;
    const staged = ov.some((o) => o.switch_name === "STALE_DAY_DRAFT_CLEAR");
    if (staleDayDraftClearEnabled() || staged) await clearStaleDayDrafts(db, staged ? { overrides: ov } : undefined).catch((e) => console.warn("[generate-pending-drafts] stale-day-draft:", String(e)));
    // 2026-12-15 作業員W1（VIEWING_CLOSE_EXPIRE・既定 off）: 締めの効く時刻を過ぎた内覧の日付の締めの下書きを消す（同じ段階の読み方）
    const stagedVce = ov.some((o) => o.switch_name === "VIEWING_CLOSE_EXPIRE");
    if (viewingCloseExpireOn() || stagedVce) await clearExpiredViewingCloseDrafts(db, stagedVce ? { overrides: ov } : undefined).catch((e) => console.warn("[generate-pending-drafts] viewing-close-expire:", String(e)));
    // 2026-12-24 作業員W1（GREETING_OVERNIGHT_CONTINUATION・既定 off）: 一晩空いた続きの番の下書きに送る前の時刻で挨拶を足す（同じ段階の読み方）
    const stagedOg = ov.some((o) => o.switch_name === "GREETING_OVERNIGHT_CONTINUATION");
    if (greetingOvernightContinuationOn() || stagedOg) await fixOvernightGreetingDrafts(db, stagedOg ? { overrides: ov } : undefined).catch((e) => console.warn("[generate-pending-drafts] overnight-greeting:", String(e)));
  }
  const threshold = new Date(Date.now() - 60 * 1000).toISOString();
  // 10分以上前のpendingは対象外（処理失敗した会話が毎分再処理され続けるのを防ぐ上限）
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // ① 60秒以上前〜10分以内にpendingになった会話（デバウンス経過・古すぎるものは除外）
  // bg-async が10分以内にクレーム済み（draft_attempted_at）の会話はフェッチ段階でスキップ（二重Sonnet防止）
  const { data: pendingConvs, error } = await db
    .from("conversations")
    .select("id, status, property_customer_id, last_sender, draft_pending_at, updated_at, draft_fail_count, brain_analyzed_at")
    .not("draft_pending_at", "is", null)
    .lte("draft_pending_at", threshold)
    .gte("draft_pending_at", tenMinutesAgo)
    .or("draft_attempted_at.is.null,draft_attempted_at.lt." + tenMinutesAgo)
    .or("draft_fail_count.is.null,draft_fail_count.lt.5")
    .limit(5); // 3→5: 同時多数メッセージ時の処理件数を増やす

  // ② 取りこぼし救済: pending_atなし（または10分以上前の古いpending）・下書きなし・24時間以内・未返信
  const { data: orphanedConvs, error: orphanedError } = await db
    .from("conversations")
    .select("id, status, property_customer_id, last_sender, draft_pending_at, updated_at, draft_fail_count, brain_analyzed_at, ai_draft")
    .eq("last_sender", "customer")
    // __TRUNCATED__・[AIX誘導中]センチネルも救済対象に含める
    // [AIX誘導中]: AIXタスクが2時間以上放置されたケース（処理ループ内でスタック判定後に進む）
    .or(`ai_draft.is.null,ai_draft.eq.__TRUNCATED__,ai_draft.eq."[AIX誘導中]"`)
    .or("draft_pending_at.is.null,draft_pending_at.lt." + tenMinutesAgo)
    // DB側リトライ制御: 10分以内に生成試行済み（draft_attempted_at）ならスキップ
    // （インメモリMapはVercelサーバーレスでインスタンス間共有されないため、DBフラグが本命の防波堤）
    .or("draft_attempted_at.is.null,draft_attempted_at.lt." + tenMinutesAgo)
    .gte("updated_at", sevenDaysAgo)
    // 2026-09-24 反証: 旧の neq 6連（lost/approved が無い）だと、ループの DRAFT_SKIP_STATUSES / post-apply（badge）でクレーム前に continue する行が
    //   draft_attempted_at を書かれず7日間ずっと候補に残り、updated_at 昇順にした事で**決定的に先頭**を占めた（実データ: 先頭1位が 09-18 の badge 行）。
    //   クエリ側で DRAFT_SKIP_STATUSES 全部と is_post_apply（badge）を落とす（NOT IN は旧 neq と同じく NULL status を含めない＝挙動を変えない）。
    //   申込へ押下・本人確認書類（aix_usage_logs / messages 由来）はクエリで落とせないので、ループ側で draft_attempted_at を書いて10分の除外に乗せる
    .not("status", "in", `(${[...DRAFT_SKIP_STATUSES].join(",")})`)
    .or("is_post_apply.is.null,is_post_apply.eq.false")
    // 5回以上失敗した会話は諦める（draft_fail_countがnullの行=未失敗も対象に含める）
    .or("draft_fail_count.is.null,draft_fail_count.lt.5")
    // 2026-09-24: 古い（長く待ったお客様）から。夜に溜まった会話を 9:00 から届いた順にさばく（旧は順序未指定）
    .order("updated_at", { ascending: true })
    .limit(3); // 2→3: orphaned救済の件数を増やす

  if (orphanedError) {
    console.error("[generate-pending-drafts] orphaned query error:", orphanedError);
  }
  console.log("[generate-pending-drafts] pending:", pendingConvs?.length ?? 0, "orphaned:", orphanedConvs?.length ?? 0, "sevenDaysAgo:", sevenDaysAgo);

  // 重複除外してまとめる ＋ メッセージ基準スキップ: 最新の顧客メッセージ（マーカー）に対して生成試行済みならスキップ。
  // 記録より新しいマーカー（＝生成後に届いた新メッセージ）なら経過時間に関係なく即座に処理対象になる。
  pruneAttemptedMarkers();
  const pendingIds = new Set((pendingConvs || []).map(c => c.id as string));
  const combined = [
    ...(pendingConvs || []).map(c => ({ ...c, __source: "pending" as const })),
    ...(orphanedConvs || [])
      .filter(c => !pendingIds.has(c.id as string))
      .map(c => ({ ...c, __source: "orphaned" as const })),
  ].filter(c => {
    const rec = attemptedMarkers.get(c.id as string);
    return rec === undefined || markerOf(c) > rec.markerMs;
  });

  if (error) {
    // pendingクエリ失敗でも、取得済みのorphaned救済分は処理を続行する
    // （従来は500即returnで、フェッチ済みorphaned行がこの実行で一切処理されず破棄されていた）
    console.error("[generate-pending-drafts] pending query error:", error);
    if (orphanedError || combined.length === 0) {
      if (runLogId) await finishCronLog(runLogId, false, undefined, error.message).catch(() => null);
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
  }

  console.log("[generate-pending-drafts] processing:", combined.length, "conversations at", new Date().toISOString());

  if (combined.length === 0) {
    // M-4: 早期returnでも finishCronLog を必ず呼ぶ（「開始したのに終了なし」の宙ぶらりんログ防止）
    if (runLogId) await finishCronLog(runLogId, true, { processed: 0 }).catch(() => null);
    return NextResponse.json({ ok: true, processed: 0, debug: { pending: pendingConvs?.length ?? 0, orphaned: orphanedConvs?.length ?? 0, orphanedError: orphanedError?.message ?? null, sevenDaysAgo } });
  }

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
    ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

  let processed = 0;
  let skipped = 0;
  let failed = 0;

  const batchStart = Date.now();
  let isFirst = true;
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）: 会話ごとに入れ物に入ってから段を読む（APPLICATION_LINE_DOCS_ONLY ほか・直列の輪なので enterWith で足りる）。表は上で1回読んだ loopStage
  for (const conv of combined) {
    // 残り時間が少ない場合は残りを次回Cronに委ねる
    if (Date.now() - batchStart > TIME_BUDGET_MS) {
      console.warn("[generate-pending-drafts] time budget exceeded, deferring rest");
      break;
    }

    const convId = conv.id as string;
    enterSwitchStage({ ...loopStage, conversationId: convId });
    const convStatus = conv.status as string;
    const pcId = conv.property_customer_id as string | null;

    // 処理間に小スリープを入れてAPI負荷を分散（直列処理）
    if (!isFirst) await new Promise(r => setTimeout(r, 1000));
    isFirst = false;

    // 2026-09-24 反証: クレーム前に continue する行にも draft_attempted_at を書く（10分の除外に乗せる）。書かないと orphaned（7日以内・updated_at 昇順・3枠）の
    //   先頭を毎分同じ行が占め、夜に溜まった会話（updated_at が新しい＝末尾）が 9:00 以降も拾われない。ai_draft は触らない・失敗回数も増やさない
    const backoffPreClaimSkip = async (why: string) => {
      const { error: bErr } = await db.from("conversations").update({ draft_attempted_at: new Date().toISOString() }).eq("id", convId);
      if (bErr) console.warn("[generate-pending-drafts] pre-claim skip の backoff 書き込み失敗:", convId, why, bErr.message);
    };
    // SKIPチェック: DB書き込み（claim）前に確認してクレーム無駄打ちを防ぐ（修正③）
    if (DRAFT_SKIP_STATUSES.has(convStatus) || conv.last_sender !== "customer") {
      await backoffPreClaimSkip("status_or_sender");
      skipped++;
      continue;
    }
    // 2026-09-23 竹内「申込中は…ここ文生成しなくて大丈夫」: status の遅れに強い判定（app/lib/post-apply.ts）。読めなければ status のまま続行
    try {
      const paFacts = await loadPostApplyFacts(db, convId);
      const pa = resolvePostApply(paFacts);
      // 2026-10-21 印だけ残って戻した会話は止めない（Claude で作る・post-apply.ts badgeOnlyMovedBack）
      if (pa.postApply && postApplyDraftSkip(paFacts)) { await backoffPreClaimSkip("post_apply:" + String(pa.reason)); skipped++; continue; }
    } catch (e) {
      console.warn("[generate-pending-drafts] post-apply の記録が読めない → status の判定のまま続行:", e instanceof Error ? e.message : String(e));
    }

    // 先にpendingをクリアして重複処理を防ぐ ＋ 生成試行時刻をDBに記録
    // （失敗しても draft_attempted_at から10分間はorphanedクエリの再試行対象外になる）
    // MEDIUM-4: 楽観的ロック — 複数インスタンスが同一会話を同時にクレームしても1つしか成功しない
    // ①pending  → draft_pending_at がまだセットされている かつ bg-async が未クレーム（draft_attempted_at）の行のみ更新
    // ②orphaned → draft_pending_at は NULL のため .not(pending,is,null) では絶対に成立しない。
    //             draft_attempted_at（未試行 or 10分以上前）をロック条件に使う
    const claimBase = db.from("conversations")
      .update({ draft_pending_at: null, draft_attempted_at: new Date().toISOString() })
      .eq("id", convId);
    const { data: claimed, error: markErr } = await (conv.__source === "orphaned"
      ? claimBase.or("draft_attempted_at.is.null,draft_attempted_at.lt." + tenMinutesAgo)
      : claimBase.not("draft_pending_at", "is", null).or("draft_attempted_at.is.null,draft_attempted_at.lt." + tenMinutesAgo)
    ).select("id");
    if (markErr) {
      // マーク失敗のまま生成すると毎分再処理＋二重生成になるためスキップ
      console.error("[generate-pending-drafts] mark update failed:", convId, markErr.message);
      skipped++;
      continue;
    }
    if (!claimed?.length) {
      // 別インスタンスが先にクレーム済み → スキップ
      skipped++;
      continue;
    }

    // クレーム成功後のみマーカーを記録（クレーム前に記録するとウォームインスタンスでorphanedが24時間ブロックされる）
    attemptedMarkers.set(convId, { markerMs: markerOf(conv), recordedAt: Date.now() });

    try {
      const [{ data: msgs }, { data: pc }] = await Promise.all([
        db.from("messages").select("sender, text, image_url, created_at, is_aix_generated").eq("conversation_id", convId)
          .order("created_at", { ascending: false }).limit(20),
        pcId
          ? db.from("property_customers")
            .select("customer_name, desired_area, floor_plan, rent_min, rent_max, ai_summary, preferences, ng_points, walk_minutes, move_in_time, building_age, other_requests, additional_conditions")
            .eq("id", pcId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      type Msg = { sender: string; text: string | null; image_url: string | null; created_at: string; is_aix_generated: boolean | null };
      // 画像のみメッセージ（image_urlあり・textなし）は "[画像]" プレースホルダとして文脈に残す
      const recentMsgs = ((msgs || []) as Msg[]).reverse().map(m => ({
        ...m,
        text: sanitizeSurrogates(m.text || (m.image_url ? "[画像]" : "")),
      }));

      // スタッフの最後のメッセージ以降の未読を全てまとめる（最大5通）
      const lastStaffIdx = recentMsgs.map((m, i) => m.sender === "staff" ? i : -1).filter(i => i >= 0).at(-1);
      const msgsAfterStaff = lastStaffIdx !== undefined ? recentMsgs.slice(lastStaffIdx + 1) : recentMsgs;
      const unreplied = msgsAfterStaff
        .filter(m => m.sender === "customer" && m.text)
        .slice(-5);

      // 2026-09-14 Hina 事例: 通は MSG_SEP でつなぐ（bg-async・画面と同じ）。"\n" だと画像の読み取り文の通と、お客様が書いた通の境目が分からず、
      //   返信生成が「画像の文字を意図の判定から外す」時に書いた言葉まで一緒に外す／読み取り文を言葉として読む
      const targetMessage = sanitizeSurrogates(unreplied.map(m => m.text).join(MSG_SEP));
      // 未読が画像/動画プレースホルダのみなら生成スキップ（文脈自体はrecentMessagesで保持される）
      // A-1（2026-09-08）: 「[スタンプ]」も画像/動画と同じ sentinel 扱い（スタンプ単独で条件全列挙ピックアップが生成されるのを防ぐ）
      const hasRealText = unreplied.some(m => m.text !== "[画像]" && m.text !== "[動画]" && m.text !== "[スタンプ]");
      if (!targetMessage.trim()) { skipped++; continue; }
      if (!hasRealText) {
        // 画像/動画のみ：返信生成不可のため sentinel を書き込んで orphaned の無限10分ループを止める
        await db.from("conversations")
          .update({ ai_draft: "[画像のみ]", draft_attempted_at: null })
          .eq("id", convId)
          .is("ai_draft", null);
        skipped++;
        continue;
      }

      type PC = { customer_name?: string; desired_area?: string; floor_plan?: string; rent_min?: number; rent_max?: number; ai_summary?: string; preferences?: string; ng_points?: string; walk_minutes?: number; move_in_time?: string; building_age?: number; other_requests?: string; additional_conditions?: string } | null;
      const pcData = pc as PC;

      // 初回対応かどうか（conversation-status.firstReplyStateOrNull・bg-async/画面と同じ関数。画像・動画だけのスタッフ送信は数えない）:
      //   こちらが何も送っていないなら status が proposing（条件フォームで自動で上がる）でも初回（2026-09-14 朱莉事例）
      let hasStaffMsg = staffHasEngaged(recentMsgs);
      // 直近20件にスタッフ返信が見つからない場合は全履歴を確認（長い会話でfirst_reply誤判定を防ぐ）
      if (!hasStaffMsg) {
        const { data: staffCheck } = await db.from("messages")
          .select("text").eq("conversation_id", convId).eq("sender", "staff").not("text", "is", null)
          .limit(20);
        hasStaffMsg = staffHasEngaged(((staffCheck ?? []) as Array<{ text: string | null }>).map((m) => ({ sender: "staff", text: m.text })));
      }
      const normalizedStatus = STATUS_ALIAS[convStatus] ?? convStatus;
      const effectiveState = firstReplyStateOrNull(convStatus, hasStaffMsg) ?? normalizedStatus;

      const customerConditions = [
        pcData?.desired_area && `エリア: ${pcData.desired_area}`,
        pcData?.floor_plan && `間取り: ${pcData.floor_plan}`,
        (pcData?.rent_min || pcData?.rent_max) && `家賃: ${[pcData?.rent_min ? manYen(pcData.rent_min) + "万円〜" : "", pcData?.rent_max ? manYen(pcData.rent_max) + "万円以内" : ""].join("")}`,
        pcData?.walk_minutes && `駅徒歩: ${pcData.walk_minutes}分以内`,
        pcData?.move_in_time && `入居: ${pcData.move_in_time}`,
        pcData?.building_age && `築年数: ${pcData.building_age}年以内`,
        pcData?.preferences && `希望: ${pcData.preferences}`,
        pcData?.ng_points && `NG: ${pcData.ng_points}`,
        pcData?.other_requests && `その他: ${pcData.other_requests}`,
        pcData?.additional_conditions && (() => {
          const clean = pcData.additional_conditions!.split("\n").map((l: string) => l.replace(/^【[^】]*】/, "").trim()).filter(Boolean).join("、");
          return clean ? `追加条件: ${clean}` : null;
        })(),
      ].filter(Boolean).join("\n");

      // ── brain直列実行（bg-async と同じ入口の cron 版・2026-08直列アーキテクチャ）─────
      // 本cronは webhook の直接 bg-async トリガーが失敗した会話の fallback。bg-async を経由しない
      // ため、そのままでは brain（分析＋required通知）が走らずに draft が生成されてしまう。
      // brain_analyzed_at が最新メッセージ（updated_at）より古い場合のみ実行する
      // （bg-async が既に brain 実行済みの会話＝draft再試行では再実行しない → required通知の重複防止。
      //   分析失敗時も brain_analyzed_at が更新される（H3）ため失敗ループでの通知連発も起きない）。
      // 実行時間: brain 最大~50s + generate-reply 最大120s ≈ 170s/件 — ループ先頭の
      // TIME_BUDGET_MS チェックで残りは次回cronに繰り越されるため maxDuration 300s 内で安全。
      // 2026-09-13 竹内（名無しの権兵衛事例）: 下の「AIXタスク進行中なら下書きを作らない」より先に動かす。
      //   旧: 古い判断で作られたやることがあると、新しいお客様発言を見たブレインを動かさずに飛ばしていた
      //   （やることは下書きを止める理由であって、新しい発言の分析を止める理由ではない）
      let brainGateDirect: BrainGateSnapshot | null = null;
      const brainAnalyzedAtMs = conv.brain_analyzed_at ? Date.parse(conv.brain_analyzed_at as string) : NaN;
      const convUpdatedAtMs = conv.updated_at ? Date.parse(conv.updated_at as string) : NaN;
      let brainStale = Number.isNaN(brainAnalyzedAtMs) || (!Number.isNaN(convUpdatedAtMs) && brainAnalyzedAtMs < convUpdatedAtMs);
      // 2026-09-13 監査: brain_analyzed_at は分析の失敗・見送り・書き込み見送りでも打刻されるため、それだけでは「分析済み」と言えない
      //   （bg-async でブレインが失敗 → cron が取りこぼしを拾ってもブレインを動かさず、判断なし（T3）で生成していた）。
      //   ブレインの判断が最新のお客様発言を見ているか（analyzed_msg_ts）でも確かめ、見ていなければ動かす
      if (!brainStale) {
        const latestCustAt = [...recentMsgs].reverse().find((m) => m.sender === "customer")?.created_at ?? null;
        if (latestCustAt) {
          const { data: metaRow } = await db.from("conversations").select("suggested_aix_meta").eq("id", convId).maybeSingle();
          const analyzedTs = (metaRow?.suggested_aix_meta as { analyzed_msg_ts?: string | null } | null)?.analyzed_msg_ts ?? null;
          brainStale = !analyzedTs || Date.parse(analyzedTs) < Date.parse(latestCustAt) - BRAIN_FRESHNESS_TOLERANCE_MS;
        }
      }
      if (brainStale) {
        try {
          // 2026-09-24: targetMessage（お客様の未返信の通）も渡す。渡さないと runConditionBrain（条件ブレイン）が cron 経路では動かず、
          //   9:00 の一括処理が bg-async 経路より忠実さで劣る（既存の cron 経路の抜けの修正でもある）。origin: cron で夜は brain-core の保険が止める
          brainGateDirect = await runBrainWithFollowups(convId, targetMessage, { origin: "cron" });
          console.log("[generate-pending-drafts] brain serial done:", convId, "gate:", brainGateDirect ? "fresh" : "null(fallback to DB fetch)");
        } catch (brainErr) {
          console.warn("[generate-pending-drafts] brain serial failed（DBフェッチにフォールバック）:", convId, String(brainErr));
        }
      }

      // 2026-10-08 竹内さんの決定（ブレインに一本化）: 下書きを止めるかは reply_mode（ブレイン）だけ（generate-reply が reply_mode=aix で止める）。
      //   やること（line_tasks）では止めない。戻す: DRAFT_BLOCK_BY_TASK=on
      const { data: cronPendingTasks } = process.env.DRAFT_BLOCK_BY_TASK === "on"
        ? await db.from("line_tasks")
          .select("task_type, created_at")
          .eq("conversation_id", convId)
          .eq("status", "pending")
        : { data: [] as Array<{ task_type: string; created_at: string | null }> };
      // 2026-09-12 竹内（名無しの権兵衛事例）: 24時間以上前のやること（誤作成・放置）は下書きを止めない（bg-async と同じ）
      const AIX_TASK_FRESH_MS = 24 * 60 * 60 * 1000;
      const freshCronTasks = (cronPendingTasks ?? []).filter((t: { created_at: string | null }) =>
        !!t.created_at && Date.now() - Date.parse(t.created_at) < AIX_TASK_FRESH_MS);
      const activeTaskTypes = freshCronTasks.map((t: { task_type: string }) => t.task_type);

      // AIX誘導タスクがある場合はdraft生成をスキップ（property_checkは短い返しを生成するため除外）
      if (activeTaskTypes.some((t: string) => AIX_SKIP_TYPES.has(t))) {
        // 既に[AIX誘導中]かつタスクが2時間以上前に作成 → スタック判定・救済試行
        const AIX_STUCK_MS = 2 * 60 * 60 * 1000;
        const convAiDraft = (conv as Record<string, unknown>).ai_draft as string | null | undefined;
        const isAlreadySentinel = convAiDraft === "[AIX誘導中]";
        const oldestAixMs = Math.min(...freshCronTasks
          .filter((t: { task_type: string }) => AIX_SKIP_TYPES.has(t.task_type))
          .map((t: { created_at: string | null }) => t.created_at ? Date.parse(t.created_at) : Infinity));
        const isStuck = isAlreadySentinel && isFinite(oldestAixMs) && (Date.now() - oldestAixMs) > AIX_STUCK_MS;
        if (!isStuck) {
          await db.from("conversations")
            .update({ ai_draft: "[AIX誘導中]", draft_attempted_at: null })
            .eq("id", convId)
            .is("ai_draft", null);
          console.log("[generate-pending-drafts] AIXタスク進行中のためdraft生成スキップ:", convId, activeTaskTypes);
          skipped++;
          continue;
        }
        console.log("[generate-pending-drafts] AIXタスク2時間以上スタック・救済試行:", convId, activeTaskTypes);
      }

      const draftRes = await fetch(`${baseUrl}/api/generate-reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: targetMessage,
          state: effectiveState,
          customerName: pcData?.customer_name || "",
          recentMessages: recentMsgs.map(m => ({ sender: m.sender, text: m.text || "", imageUrl: m.image_url ?? undefined, createdAt: m.created_at, isAix: m.is_aix_generated ?? false })),
          customerConditions,
          customerSummary: pcData?.ai_summary || "",
          activeTaskTypes,
          // RLHF断絶修正: conversationId を渡して generate-reply 側の logKnowledgeApply を発火させる
          // （knowledge_apply_log に記録され、text_retention / deal_outcome フィードバックの対象になる）
          // ※ generate-reply 側も成功時に ai_draft を保存するが、同一クリーンテキストの冪等な上書きなので二重化の実害なし。
          //    max_tokens 時は generate-reply は保存スキップ → 本cronが後から __TRUNCATED__ センチネルを書くため整合する。
          conversationId: convId,
          // reply_modeゲート有効化（brain判定がaixなら自動ドラフトを生成しない）
          enforceReplyModeGate: true,
          // S-4: 初回判定を履歴窓ではなく全履歴の事実で渡す（生成側の初回挨拶強制と final-check の初回免除を一致させる）
          hasStaffReplied: hasStaffMsg,
          // brain直列実行の結果を直接渡す（generate-reply側のDBフェッチをスキップ）。
          // null（stale判定で未実行 / 分析失敗）時は渡さず従来のDBフェッチに任せる
          ...(brainGateDirect ? { brainMetaDirect: brainGateDirect } : {}),
          // 本文末尾に <<<STOP_REASON:xxx>>> トレーラーを付けてもらう（尻切れドラフトの品質ゲート用）
          includeStopReason: true,
        }),
        signal: AbortSignal.timeout(PER_CONV_TIMEOUT_MS),
      });

      if (!draftRes.ok || !draftRes.body) {
        const errBody = await draftRes.text().catch(() => "(body読み取り失敗)");
        console.error("[generate-pending-drafts] generate-reply HTTPエラー:", convId, "status:", draftRes.status, "body:", errBody.slice(0, 200));
        await db.from("conversations").update({
          draft_fail_count: (conv.draft_fail_count ?? 0) + 1,
          draft_last_error: `HTTP ${draftRes.status}: ${errBody.slice(0, 500)}`,
        }).eq("id", convId);
        failed++;
        continue;
      }

      const reader = draftRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "", metaDone = false, fullText = "", metaFailed = false, aixGateSkipped = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        if (!metaDone) {
          buffer += chunk;
          const nl = buffer.indexOf("\n");
          if (nl >= 0) {
            const metaLine = buffer.slice(0, nl);
            let metaOk = false, metaReason = "";
            try {
              const m = JSON.parse(metaLine) as { ok: boolean; reason?: string };
              metaOk = m.ok === true;
              metaReason = m.reason ?? "";
            } catch { /* パース失敗 → metaOk=false */ }
            if (!metaOk) {
              if (metaReason === "aix_required") {
                // ゲート側で ai_draft="[AIX誘導中]" + draft_pending_at=null 保存済み → 失敗カウントせずスキップ
                aixGateSkipped = true;
                break;
              }
              console.error("[generate-pending-drafts] generate-reply メタ行NG（ok:false or JSONパース失敗）:", convId, "meta:", metaLine.slice(0, 200));
              metaFailed = true;
              break;
            }
            metaDone = true;
            fullText = buffer.slice(nl + 1);
          }
        } else {
          fullText += chunk;
        }
      }
      // マルチバイト文字がチャンク境界で分断された場合の残りをフラッシュ（日本語末尾文字の欠け防止）
      fullText += decoder.decode();

      // reply_modeゲート発火: 失敗経路（draft_fail_countインクリメント）に入れず正常スキップ扱い
      if (aixGateSkipped) {
        console.log("[generate-pending-drafts] reply_mode=aix スキップ:", convId);
        skipped++;
        continue;
      }

      if (metaFailed || !metaDone) {
        if (!metaFailed) console.error("[generate-pending-drafts] ストリームがメタ行なしで終了:", convId, "buffer:", buffer.slice(0, 200));
        await db.from("conversations").update({
          draft_fail_count: (conv.draft_fail_count ?? 0) + 1,
          draft_last_error: metaFailed ? "generate-reply meta line NG (ok:false or parse error)" : "stream ended without meta line",
        }).eq("id", convId);
        failed++;
        continue;
      }

      // 内部タグ（<<<STOP_REASON:xxx>>> / <<<SUGGESTED_AIX:{...}>>>）を抽出して本文から除去
      // ⚠️ 末尾アンカー（$）での抽出は禁止 — SUGGESTED_AIX が STOP_REASON の後に付くケースがあり、
      //    $ アンカーだとマッチ失敗してタグ入りのまま ai_draft に保存される（顧客に内部指示が届く事故の原因）
      // （suggested_aix_meta は brain（runBrainAndNotify）が draft 生成前に書き込み済みのため、ここでは書かない。除去のみ行う）
      let finalDraft = fullText.trim();
      let stopReason = "";
      const trailerMatch = finalDraft.match(/<<<STOP_REASON:([\w-]*)>>>/);
      if (trailerMatch) {
        stopReason = trailerMatch[1];
      }
      // 2026-12-10 作業員D: FINAL_CHECK 等も含めて内部の印を全部外す（印だけの下書きを保存しない・draft-text.stripStreamTrailers）
      finalDraft = stripStreamTrailers(finalDraft
        .replace(/\n?<<<STOP_REASON:[\w-]*>>>/g, "")
        .replace(/\n?<<<SUGGESTED_AIX:[\s\S]*?>>>/g, ""));

      // 品質ゲート①: max_tokens 尻切れドラフトは保存しない
      // MEDIUM-3: センチネル値 "__TRUNCATED__" を保存して尻切れドラフトの誤送信を防ぐ
      // __TRUNCATED__ はorphaned救済の再試行対象になったため、attempted_at はクリアせず残す
      // （null にすると orphaned クエリを毎分すり抜けて無限リトライになる。10分バックオフで再試行）
      // 新しい顧客メッセージが来れば draft_pending_at が再セットされ①経由で即再生成される
      if (stopReason === "max_tokens") {
        console.warn("[generate-pending-drafts] draft truncated (stop_reason=max_tokens), saving sentinel:", convId);
        await db.from("conversations")
          .update({
            ai_draft: "__TRUNCATED__",
            draft_fail_count: (conv.draft_fail_count ?? 0) + 1,
            draft_last_error: "stop_reason=max_tokens: draft truncated",
          })
          .eq("id", convId)
          .is("ai_draft", null);
        failed++;
        continue;
      }

      // 2026-09-13 監査 抜け2: 生成中にお客様の新しい発言が届いていたら、この（前の発言向けの）下書きは保存しない
      //   （生成中の印だけ外す。webhook が立てた draft_pending_at で次の cron が新しい発言まで含めて作り直す。判定は draft-supersede.ts）
      const answeredCustomerAt = unreplied.at(-1)?.created_at ?? null;
      const supersededBy = finalDraft ? await newerCustomerMessageAfter(convId, answeredCustomerAt) : null;
      if (supersededBy) {
        console.log(JSON.stringify({ tag: "draft:superseded", conversationId: convId, answeredAt: answeredCustomerAt, newerAt: supersededBy, caller: "cron" }));
        await db.from("conversations").update(SUPERSEDED_DRAFT_UPDATE).eq("id", convId);
        skipped++;
      } else if (finalDraft) {
        // 品質ゲート②: プレースホルダ（[日付] [物件名] 等）残存は警告ログのみ（保存はする）
        const leftover = detectPlaceholders(finalDraft);
        if (leftover.length > 0) {
          console.warn("[generate-pending-drafts] placeholder remains in draft:", convId, leftover.join(" "));
        }
        // 成功時: 下書き保存 ＋ attempted_at クリア + fail_count リセット（API障害回復後にorphaned救済が再度拾えるようにする）
        // .is("ai_draft", null) ガード: bg-async が先に保存した下書きを上書きしない
        const convAiDraftForSave = (conv as Record<string, unknown>).ai_draft as string | null | undefined;
        const saveGuard = convAiDraftForSave === "[AIX誘導中]" ? `ai_draft.is.null,ai_draft.eq."[AIX誘導中]"` : "ai_draft.is.null";
        await db.from("conversations").update({ ai_draft: finalDraft, draft_attempted_at: null, draft_fail_count: 0 }).eq("id", convId).or(saveGuard);
        // 2026-10-20 すれ違い（P1 54ec8c71）: 判定と保存の間に届いたお客様の発言を保存の後にもう一度見る（draft-supersede）
        await revertDraftIfSupersededAfterSave(convId, answeredCustomerAt, finalDraft, "cron");
        processed++;
      } else {
        // タグ除去後に本文が空 → 生成失敗として記録（attempted_at は残し10分バックオフで再試行させる）
        console.error("[generate-pending-drafts] 生成結果が空（タグ除去後）:", convId, "raw:", fullText.slice(0, 200));
        await db.from("conversations").update({
          draft_fail_count: (conv.draft_fail_count ?? 0) + 1,
          draft_last_error: `empty draft after tag removal. raw: ${fullText.slice(0, 500)}`,
        }).eq("id", convId);
        failed++;
      }
    } catch (e) {
      // fetchタイムアウト（AbortSignal 45秒）・ネットワーク断・DB例外もここに落ちる
      console.error("[generate-pending-drafts] convId:", convId, e);
      const errMsg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      try {
        // draft_attempted_at は上書きしない（クレーム時のタイムスタンプを維持 → 10分バックオフ有効）
        // null にリセットすると1分毎に連打リトライして draft_fail_count を無駄に消費する
        await db.from("conversations").update({
          draft_fail_count: (conv.draft_fail_count ?? 0) + 1,
          draft_last_error: errMsg,
        }).eq("id", convId);
      } catch { /* DB更新失敗は無視 */ }
      failed++;
    }
  }

  // M-4: 正常終了時も finishCronLog を必ず呼ぶ（従来はエラー時のみ記録され、成功実行が「終了なし」で残っていた）
  if (runLogId) await finishCronLog(runLogId, true, { processed, skipped, failed }).catch(() => null);
  return NextResponse.json({ ok: true, processed, skipped, failed });
}
