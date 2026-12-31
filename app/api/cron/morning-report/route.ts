// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";
import { isWaitPromiseNotes } from "@/app/lib/promise-timing";
import { flagOn } from "@/app/lib/brain-attention";
import { aixButtonText } from "@/app/lib/aix-action-text";
import { legacyActionWinRatesEnabled, outcomeApplyBasisEnabled, attributionLineOf } from "@/app/lib/application-reach";
import { pickConfirmCandidate, outcomeConfirmEnabled } from "@/app/lib/outcome-confirm";
import { checkRagProbes, ragProbesWarningLine } from "@/app/lib/rag-probes-check";
import { checkSchemaObjects, schemaObjectsWarningLine } from "@/app/lib/schema-objects-check";
import { checkCaptureStalls } from "@/app/lib/line-watch-eval-server";
import { watchStallAlertEnabled } from "@/app/lib/line-watch-scope";
import { loadSelfReviewSection } from "@/app/lib/self-review-morning";
import { staffTodoListEnabled } from "@/app/lib/staff-todo-list";
import { lossPatternFetchOn } from "@/app/lib/prompt-cache";
import { sendDailyImproveShare } from "@/app/lib/daily-improve-share";

export const maxDuration = 60;

const ACCOUNT_LABEL: Record<string, string> = {
  sumora: "スモラ", ieyasu: "イエヤス", giga: "ギガ賃貸", hasu: "ハス",
};

// AIXアクション種別の表示ラベル（auto-template-candidates と同一マッピング）
const AIX_ACTION_LABEL: Record<string, string> = {
  property_send: "物件ピックアップした",
  property_recommendation: "オススメ",
  property_check_result: "物件確認",
  viewing_invite: "内覧誘導",
  application_push: "申込誘導",
  meeting_place: "待ち合わせ",
  condition_hearing: "ヒアリング",
  estimate_sheet: "見積書",
  greeting_viewing: "内覧挨拶",
};

function relTime(d?: string | null): string {
  if (!d) return "不明";
  const diff = Date.now() - new Date(d).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 24) return `${h}時間前`;
  return `${Math.floor(h / 24)}日前`;
}

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const runLogId = await startCronLog("morning-report");

  // 30日/60日自動クローズ: 溜まったpending項目を自動dismissする（毎朝実行）
  await Promise.allSettled([
    supabase.from("ai_feedback_items")
      .update({ status: "dismissed", updated_at: new Date().toISOString() })
      .eq("status", "pending")
      // aix_boundary（線引き質問）は人間回答が必須の学習ループ起点のため自動クローズ対象外
      // ※ category は nullable のため NULL 行も自動クローズ対象に含める（.neq だけだと NULL 行が漏れて永久pending化する）
      .or("category.is.null,category.neq.aix_boundary")
      .lt("created_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
    supabase.from("aix_feature_suggestions")
      .update({ status: "dismissed", updated_at: new Date().toISOString() })
      .eq("status", "pending")
      .eq("suggestion_type", "new_button")
      .lt("created_at", new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString()),
  ]);

  // LINEグループ設定
  let groupId: string | null = process.env.LINE_STAFF_GROUP_ID ?? null;
  if (!groupId) {
    const { data } = await supabase.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
    groupId = (data?.value as string) ?? null;
  }
  const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN ?? process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
  if (!groupId || !token) {
    return NextResponse.json({ ok: false, error: "LINE config missing" }, { status: 500 });
  }

  const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // B10: aix_action_attribution の最新期間フィルターをDB側に移動（JS-only limit:50 では大量テンプレ時に欠損する）
  //      直近2週分（今週 + 先週）のみ取得することで limit を超える前に正確に絞り込む
  const _jstNowW = new Date(Date.now() + 9 * 3600 * 1000);
  const _dowW = (_jstNowW.getUTCDay() + 6) % 7; // 月=0
  const _mondayJst = new Date(_jstNowW.getTime() - _dowW * 86400 * 1000);
  _mondayJst.setUTCHours(0, 0, 0, 0);
  const twoWeeksAgoMondayStr = new Date(_mondayJst.getTime() - 7 * 86400 * 1000).toISOString().slice(0, 10);

  // JST今日00:00 / 昨日00:00 をUTCで計算
  const nowJst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const todayStart = new Date(Date.UTC(
    nowJst.getUTCFullYear(),
    nowJst.getUTCMonth(),
    nowJst.getUTCDate()
  ) - 9 * 60 * 60 * 1000); // JST today 00:00
  const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000); // JST yesterday 00:00

  // 並列取得
  const [
    { data: pendingTasks, error: tasksErr },
    { data: unrepliedConvs, error: unrepliedErr },
    { data: hotCustomers, error: hotErr },
    { data: attributionRow, error: attributionRowErr },
    { data: adoptionLogs, error: adoptionErr },
    { data: lossPatterns, error: lossErr },
    { data: topTemplates, error: templatesErr },
    { count: wonCount, error: wonErr },
    { count: pendingCandidates, error: candidatesErr },
    { data: aixLogs, error: aixErr },
    { data: attributionRows, error: attributionRowsErr },
    { data: readinessRow, error: readinessErr },
    { data: guardRow, error: guardErr },
    { count: failedScheduledCount, error: failedScheduledErr },
    { data: winPatternRow, error: winPatternErr },
    { count: confirmedKnowledgeCount, error: confirmedKnowledgeErr },
    { count: discardedAixCount, error: discardedAixErr },
  ] = await Promise.all([
    // ① 未完了タスク
    supabase
      .from("line_tasks")
      .select("id, conversation_id, task_type, customer_name, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(100),

    // ② 未返信の会話（お客さんが最後に送信 & 2日以内）
    supabase
      .from("conversations")
      .select("id, customer_name, account, updated_at")
      .eq("last_sender", "customer")
      .neq("status", "closed_won")
      .gte("updated_at", twoDaysAgo)
      .order("updated_at", { ascending: false })
      .limit(10),

    // ③ 今日物件を出すべきホット顧客
    supabase
      .from("property_customers")
      .select("id, customer_name, status, last_property_sent_at")
      .in("status", ["hot", "new_inquiry"])
      .order("last_property_sent_at", { ascending: true, nullsFirst: true })
      .limit(10),

    // ④ AI貢献率メトリクス（calc-ai-attribution が毎日計算）
    supabase
      .from("ai_prompts")
      .select("content")
      .eq("key", "ai_attribution_metrics")
      .maybeSingle(),

    // ⑤ 提案採択/却下ログ（直近7日）
    supabase
      .from("action_pattern_logs")
      .select("source")
      .in("source", ["suggestion_accepted", "suggestion_dismissed"])
      .gte("created_at", sevenDaysAgo)
      .limit(500),

    // ⑥ 失注パターントップ3（2026-11-06 作業員9・弱い所 325: 既定で引かない＝LOSS_PATTERN_FETCH=on で戻す・行は0）
    lossPatternFetchOn()
      ? supabase
          .from("ai_reply_knowledge")
          .select("title, importance")
          .like("title", "失注パターン%")
          .order("importance", { ascending: false })
          .limit(3)
      : Promise.resolve({ data: [] as Array<{ title: string; importance: number }>, error: null }),

    // ⑦ テンプレ使用ランキング（上位3件）
    // ※カラム名は label（name ではない）。use_count が NULL の行は末尾に回す
    supabase
      .from("templates")
      .select("label, category, use_count")
      .order("use_count", { ascending: false, nullsFirst: false })
      .limit(3),

    // ⑧ 昨日の成約数（closed_won になった件数）
    supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("status", "closed_won")
      .gte("updated_at", yesterdayStart.toISOString())
      .lt("updated_at", todayStart.toISOString()),

    // ⑨ AIXテンプレート候補の未レビュー件数
    supabase
      .from("ai_template_candidates")
      .select("*", { count: "exact", head: true })
      .eq("is_adopted", false)
      .eq("is_dismissed", false),

    // ⑩ 昨日のAIX使用ログ（アクション別サマリー用）
    supabase
      .from("aix_usage_logs")
      .select("aix_type")
      .gte("created_at", yesterdayStart.toISOString())
      .lt("created_at", todayStart.toISOString()),

    // ⑪ 成果アトリビューション（直近2週分をDB側で絞り込む — B10: JS-only limit では大量テンプレ時に欠損）
    supabase
      .from("aix_action_attribution")
      .select("action_type, template_label, win_rate, usage_count, period_start")
      .gte("period_start", twoWeeksAgoMondayStr)
      .order("period_start", { ascending: false })
      .limit(200),

    // ⑫ 自動返信化準備スコア（auto-reply-readiness cron が毎日更新）
    supabase
      .from("ai_prompts")
      .select("content")
      .eq("key", "auto_reply_readiness")
      .maybeSingle(),

    // ⑬ 自動返信ガードレール発動記録（auto-reply-guard cron が毎週月曜更新）
    supabase
      .from("ai_prompts")
      .select("content")
      .eq("key", "auto_reply_guard_latest")
      .maybeSingle(),

    // ⑭ 予約メッセージ送信失敗（直近24時間・send-scheduled-messages の silent fail 可視化）
    supabase
      .from("scheduled_messages")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed")
      .gte("updated_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),

    // ⑮ 勝ちパターン週次評価サマリー（eval-winning-pattern が ai_prompts に保存）
    supabase
      .from("ai_prompts")
      .select("content")
      .eq("key", "winning_pattern_eval_latest")
      .maybeSingle(),

    // ⑯ 確認済みナレッジ数（hypothesis_status='confirmed'）
    supabase
      .from("ai_reply_knowledge")
      .select("id", { count: "exact", head: true })
      .eq("hypothesis_status", "confirmed"),

    // ⑰ 昨日の discarded AIX 生成数（aix_generate_log）
    supabase
      .from("aix_generate_log")
      .select("id", { count: "exact", head: true })
      .eq("status", "discarded")
      .gte("generated_at", yesterdayStart.toISOString())
      .lt("generated_at", todayStart.toISOString()),
  ]);

  // クエリエラーのログ（レポート本体は送る。失敗したセクションは空になるだけ）
  if (tasksErr) console.error("[morning-report] tasks query:", tasksErr.message);
  if (unrepliedErr) console.error("[morning-report] unreplied query:", unrepliedErr.message);
  if (hotErr) console.error("[morning-report] hotCustomers query:", hotErr.message);
  if (attributionRowErr) console.error("[morning-report] attributionRow query:", attributionRowErr.message);
  if (adoptionErr) console.error("[morning-report] adoptionLogs query:", adoptionErr.message);
  if (lossErr) console.error("[morning-report] lossPatterns query:", lossErr.message);
  if (templatesErr) console.error("[morning-report] topTemplates query:", templatesErr.message);
  if (wonErr) console.error("[morning-report] wonCount query:", wonErr.message);
  if (candidatesErr) console.error("[morning-report] pendingCandidates query:", candidatesErr.message);
  if (aixErr) console.error("[morning-report] aixLogs query:", aixErr.message);
  if (attributionRowsErr) console.error("[morning-report] attributionRows query:", attributionRowsErr.message);
  if (readinessErr) console.error("[morning-report] readiness query:", readinessErr.message);
  if (guardErr) console.error("[morning-report] guard query:", guardErr.message);
  if (failedScheduledErr) console.error("[morning-report] failedScheduled query:", failedScheduledErr.message);
  if (winPatternErr) console.error("[morning-report] winPattern query:", winPatternErr.message);
  if (confirmedKnowledgeErr) console.error("[morning-report] confirmedKnowledge query:", confirmedKnowledgeErr.message);
  if (discardedAixErr) console.error("[morning-report] discardedAix query:", discardedAixErr.message);

  // AI貢献率フッター（メトリクスがあれば1行追加）
  let attributionLine = "";
  try {
    const m = attributionRow?.content ? JSON.parse(attributionRow.content as string) : null;
    // 2026-10-08 竹内さん: 申込で数える（calc-ai-attribution が basis=applied で作る）・確定の成約は別に並べる（attributionLineOf）
    const line = attributionLineOf(m);
    if (line) attributionLine = `\n\n${line}`;
  } catch {
    // JSONパース失敗時はスキップ（レポート本体は送る）
  }

  // 📊 統計サマリー（昨日の成約・提案採択率・失注パターン・テンプレランキング）
  const statsLines: string[] = [];

  // 昨日の成約数 → 2026-10-08 竹内さんの決定①（このツールの成功＝申込に届いた事）: 昨日の申込（結果の台帳 deal_outcomes の applied_at・JST 9:30 に作り直した後）。
  //   旧（closed_won＝自動の推定の成約込み）に戻す: OUTCOME_APPLY_BASIS=off
  if (outcomeApplyBasisEnabled(process.env)) {
    const { count: appliedCount, error: appliedErr } = await supabase
      .from("deal_outcomes")
      .select("id", { count: "exact", head: true })
      .gte("applied_at", yesterdayStart.toISOString())
      .lt("applied_at", todayStart.toISOString());
    if (appliedErr) console.error("[morning-report] appliedCount query:", appliedErr.message);
    statsLines.push(`📝 昨日の申込: ${appliedCount ?? 0}件`);
  } else {
    statsLines.push(`🎉 昨日の成約: ${wonCount ?? 0}件`);
  }
  // 2026-10-08 竹内さんの決定②: 申込から30日たって結果がまだ分からない案件（会話を開くと帯で選べる）。OUTCOME_CONFIRM=off で出さない
  if (outcomeConfirmEnabled(process.env)) {
    try {
      const { data: confirmRows, error: confirmErr } = await supabase
        .from("deal_outcomes")
        .select("conversation_id, episode_no, applied_at, result, result_certainty, result_evidence, locked, staff_confirmed_at, confirm_snooze_until, property_name, room_no")
        .lt("applied_at", new Date(Date.now() - 30 * 86_400_000).toISOString())
        .in("result", ["in_progress", "won"])
        .limit(1000);
      if (confirmErr) throw new Error(confirmErr.message);
      const byConv = new Map<string, unknown[]>();
      for (const r of confirmRows ?? []) { const a = byConv.get(r.conversation_id) ?? []; a.push(r); byConv.set(r.conversation_id, a); }
      // 一番新しい案件で聞く（pickConfirmCandidate）ので、会話ごとの全部の行を読む
      const ids = [...byConv.keys()];
      const allRows: unknown[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await supabase.from("deal_outcomes")
          .select("conversation_id, episode_no, applied_at, result, result_certainty, result_evidence, locked, staff_confirmed_at, confirm_snooze_until, property_name, room_no")
          .in("conversation_id", ids.slice(i, i + 200));
        allRows.push(...(data ?? []));
      }
      const grouped = new Map<string, unknown[]>();
      for (const r of allRows) { const a = grouped.get(r.conversation_id) ?? []; a.push(r); grouped.set(r.conversation_id, a); }
      const waiting = [...grouped.values()].map((rows) => pickConfirmCandidate(rows, Date.now())).filter(Boolean)
        .sort((a, b) => Date.parse(a.appliedAt) - Date.parse(b.appliedAt));
      if (waiting.length) {
        const { data: names } = await supabase.from("conversations").select("id, customer_name").in("id", waiting.slice(0, 5).map((w) => w.conversationId));
        const nameOf = new Map((names ?? []).map((n) => [n.id, n.customer_name ?? "（名前なし）"]));
        const lines = waiting.slice(0, 5).map((w) => `  ・${nameOf.get(w.conversationId) ?? "（名前なし）"} 申込から${w.daysSinceApplied}日${w.propertyLabel ? `（${w.propertyLabel}）` : ""}`);
        statsLines.push(`🔔 申込から30日・結果の確認待ち ${waiting.length}件（会話を開くと選べます）:\n${lines.join("\n")}${waiting.length > 5 ? `\n  ほか${waiting.length - 5}件` : ""}`);
      }
    } catch (e) {
      console.error("[morning-report] outcome confirm:", e instanceof Error ? e.message : String(e));
    }
  }

  // 提案採択率（直近7日）
  const accepted = adoptionLogs?.filter((l) => l.source === "suggestion_accepted").length || 0;
  const dismissed = adoptionLogs?.filter((l) => l.source === "suggestion_dismissed").length || 0;
  const adoptionRate = (accepted + dismissed) > 0
    ? Math.round(accepted / (accepted + dismissed) * 100) : null;
  if (adoptionRate !== null) {
    statsLines.push(`✅ 提案採択率: ${adoptionRate}%（採択${accepted}件 / 却下${dismissed}件）`);
  }

  // 失注パターントップ3
  if (lossPatterns && lossPatterns.length > 0) {
    const lines = lossPatterns.map((p, i) => `  ${i + 1}. ${(p.title as string).replace(/^失注パターン[:：]?\s*/, "")}`);
    statsLines.push(`⚠️ 失注パターントップ3:\n${lines.join("\n")}`);
  }

  // テンプレ使用ランキング（use_count が 0 / NULL のテンプレは除外。クエリ失敗時も安全にスキップ）
  const usedTemplates = (topTemplates ?? []).filter((t) => (t.use_count ?? 0) > 0);
  if (usedTemplates.length > 0) {
    const rank = usedTemplates.map((t, i) => `${i + 1}位 ${t.label}(${t.use_count ?? 0}回)`).join(" / ");
    statsLines.push(`📄 テンプレ使用ランキング: ${rank}`);
  }

  // 昨日のAIX使用状況サマリー（アクション別件数）
  if (aixLogs && aixLogs.length > 0) {
    const typeCounts = new Map<string, number>();
    for (const log of aixLogs) {
      const t = (log.aix_type as string) ?? "unknown";
      typeCounts.set(t, (typeCounts.get(t) ?? 0) + 1);
    }
    const summary = [...typeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([type, n]) => `${AIX_ACTION_LABEL[type] ?? type}${n}回`)
      .join(" / ");
    statsLines.push(`🤖 昨日のAIX: ${summary}（計${aixLogs.length}回）`);
  }

  // 予約メッセージ送信失敗（直近24時間・0件ならスキップ）
  if ((failedScheduledCount ?? 0) > 0) {
    statsLines.push(`❌ failed_scheduled_messages: ${failedScheduledCount}件（直近24hの予約メッセージ送信失敗。予約一覧から再送/確認をお願いします）`);
  }

  // AIXテンプレート候補の未レビュー件数（5件以上は警告マーク）
  if ((pendingCandidates ?? 0) > 0) {
    const mark = (pendingCandidates ?? 0) >= 5 ? " ⚠️ 溜まっています！レビューをお願いします" : "";
    statsLines.push(`📋 AIXテンプレート候補: ${pendingCandidates}件未レビュー${mark}`);
  }

  /**
   * 2026-11-14 竹内さん「ちゃんとデータベースとの連携ができているのか。この点も強化するのと補強する。そして強化する」:
   *   **物件検索の学習とDBの連携**を毎朝1行で見張る。
   *   見る所: 記録→学習→拡張が読む値 までが通っているか。
   *   ⚠ ここが止まると自動検索が学べない（実際に何日も気づけなかった）。
   */
  try {
    const { data: profRow } = await supabase
      .from("human_learn_profile")
      .select("created_at, source_rows, bundle")
      .eq("scope", "all")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const bundle = (profRow?.bundle ?? null) as {
      next?: Record<string, unknown>;
      sequence_flow?: { sequence?: unknown[] };
      by_mode?: Record<string, unknown>;
      mode_counts?: Record<string, number>;
      learn_plan?: { summary?: string };
      lines?: string[];
    } | null;
    if (!bundle) {
      statsLines.push("🧠 物件検索の学習: ⚠️ まだ束がありません（/api/human-learn-profile が動いていない可能性）");
    } else {
      const nx = Object.keys(bundle.next ?? {}).length;
      const seq = (bundle.sequence_flow?.sequence ?? []).length;
      const byMode = Object.keys(bundle.by_mode ?? {}).length;
      const modes = bundle.mode_counts ?? {};
      // 直近4日を「新しい録画が届いているか」の目安にする
      const fresh = profRow?.created_at ? new Date(String(profRow.created_at)).getTime() > Date.now() - 4 * 86400_000 : false;
      const mark = nx === 0 ? " ⚠️ 押す順番が0（学習が止まっています）" : (!fresh ? " ⚠️ 束が古い（録画・記録が届いていない）" : "");
      statsLines.push(
        `🧠 物件検索の学習: 押す順番${nx}通り・一連${seq}手・モード別${byMode}種`
        + `（記録${profRow?.source_rows ?? 0}件 / 通常${modes.normal ?? 0}・自動${modes.aix ?? 0}）${mark}`,
      );
      if (bundle.learn_plan?.summary) statsLines.push(`   統括: ${bundle.learn_plan.summary.slice(0, 160)}`);
    }
  } catch (e) {
    statsLines.push(`🧠 物件検索の学習: ⚠️ 確認できません（${e instanceof Error ? e.message.slice(0, 80) : "?"}）`);
  }

  // 🤖 自動返信化候補（auto_reply_readiness で ready: true の aix_type がある場合のみ表示。0件ならセクション省略）
  try {
    const readiness = readinessRow?.content
      ? JSON.parse(readinessRow.content as string) as {
          scores?: Array<{ aix_type: string; acceptance_rate?: number | null; edit_rate?: number | null; ready?: boolean; reason?: string | null }>;
        }
      : null;
    const readyScores = (readiness?.scores ?? []).filter((s) => s.ready === true);
    if (readyScores.length > 0) {
      const lines = readyScores.map((s) => {
        const label = AIX_ACTION_LABEL[s.aix_type] ?? s.aix_type;
        const metrics = [
          typeof s.acceptance_rate === "number" ? `採択${Math.round(s.acceptance_rate * 100)}%` : "",
          typeof s.edit_rate === "number" ? `編集${Math.round(s.edit_rate * 100)}%` : "",
        ].filter(Boolean).join("・");
        return `  ・${label}${metrics ? `（${metrics}）` : ""}`;
      });
      // 2026-09-19 竹内「自動返信のところ🤖の絵文字入っているの抜く」
      statsLines.push(`自動返信化候補:\n${lines.join("\n")}`);
    }
  } catch {
    // JSONパース失敗時はスキップ（レポート本体は送る）
  }

  // ⚠️ 自動返信化の一時停止（auto-reply-guard のキルスイッチ発動時のみ・直近8日以内の記録が対象）
  try {
    const guard = guardRow?.content
      ? JSON.parse(guardRow.content as string) as {
          report_date?: string;
          paused?: Array<{ aix_type: string; week1_rate?: number; week2_rate?: number; week3_rate?: number }>;
        }
      : null;
    const isRecent = guard?.report_date
      ? Date.now() - new Date(guard.report_date).getTime() < 8 * 24 * 60 * 60 * 1000
      : false;
    if (isRecent && (guard?.paused?.length ?? 0) > 0) {
      const pct = (r?: number) => (typeof r === "number" ? `${Math.round(r * 100)}%` : "?");
      const lines = (guard?.paused ?? []).map((p) => {
        const label = AIX_ACTION_LABEL[p.aix_type] ?? p.aix_type;
        return `  ・${label}（採択率 ${pct(p.week1_rate)}→${pct(p.week2_rate)}→${pct(p.week3_rate)}）`;
      });
      statsLines.push(`⚠️ 自動返信化を一時停止:\n${lines.join("\n")}`);
    }
  } catch {
    // JSONパース失敗時はスキップ（レポート本体は送る）
  }

  // 成果アトリビューション（最新週の成約率上位3テンプレ）
  // 2026-10-08 竹内さんの決定⑥: 推定の成約込みの成約率は出さない（既定）。旧に戻す: BRAIN_ACTION_WIN_RATES=on
  const latestPeriod = legacyActionWinRatesEnabled(process.env) ? attributionRows?.[0]?.period_start as string | undefined : undefined;
  if (latestPeriod) {
    const topAttribution = (attributionRows ?? [])
      .filter((r) => r.period_start === latestPeriod && (r.usage_count ?? 0) > 0 && r.win_rate != null)
      .sort((a, b) => (b.win_rate as number) - (a.win_rate as number))
      .slice(0, 3);
    if (topAttribution.length > 0) {
      const lines = topAttribution.map((r, i) => {
        const label = (r.template_label as string) ?? AIX_ACTION_LABEL[r.action_type as string] ?? r.action_type;
        const pct = Math.round((r.win_rate as number) * 100);
        return `  ${i + 1}. ${AIX_ACTION_LABEL[r.action_type as string] ?? r.action_type}「${label}」— 成約率${pct}%（${r.usage_count}回使用）`;
      });
      statsLines.push(`🏆 先週の成果テンプレTOP3:\n${lines.join("\n")}`);
    }
  }

  // 📊 テンプレート週次レポート（月曜のみ。analyze-template-chains が月曜JST 8:30に更新 → 9:45のレポートで配信）
  const jstDay = new Date(Date.now() + 9 * 3600 * 1000).getUTCDay(); // JST曜日。0=日曜、1=月曜
  if (jstDay === 1) {
    try {
      const { data: reportRow } = await supabase
        .from("ai_prompts")
        .select("content")
        .eq("key", "template_improvement_report")
        .maybeSingle();
      const report = reportRow?.content
        ? JSON.parse(reportRow.content as string) as {
            updated?: string;
            improvement_proposals?: Array<{ template_label?: string; proposal?: string; priority?: string }>;
            weekly_changes?: { summary?: string; notable?: string };
          }
        : null;
      // 直近8日以内の更新のみ表示（analyze-template-chains 失敗週に古いレポートを再掲しない）
      const isRecent = report?.updated
        ? Date.now() - new Date(report.updated).getTime() < 8 * 24 * 60 * 60 * 1000
        : false;
      if (report && isRecent) {
        const lines: string[] = [];
        if (report.weekly_changes?.summary) lines.push(`今週の傾向: ${report.weekly_changes.summary}`);
        if (report.weekly_changes?.notable) lines.push(`注目変化: ${report.weekly_changes.notable}`);
        const highPriority = (report.improvement_proposals ?? [])
          .filter((p) => p.priority === "high" && p.proposal)
          .slice(0, 3);
        if (highPriority.length > 0) {
          lines.push("改善提案（優先度高）:");
          for (const p of highPriority) {
            lines.push(`・${p.template_label ? `${p.template_label}: ` : ""}${p.proposal}`);
          }
        }
        if (lines.length > 0) {
          statsLines.push(`📊 テンプレート週次レポート\n${lines.join("\n")}`);
        }
      }
    } catch {
      // JSONパース失敗時はスキップ（レポート本体は送る）
    }

    // 🎯 テンプレートシーン別パターン（analyze-template-chains の Opus 4.8 シーン名付け・上位3件）
    try {
      const { data: insightsRow } = await supabase
        .from("ai_prompts")
        .select("content")
        .eq("key", "template_scene_insights")
        .maybeSingle();
      const insights = insightsRow?.content
        ? JSON.parse(insightsRow.content as string) as {
            updated?: string;
            scene_insights?: Array<{ pattern_name?: string; description?: string; aix_type?: string }>;
          }
        : null;
      // 直近8日以内の更新のみ表示（analyze-template-chains 失敗週に古いインサイトを再掲しない）
      const insightsRecent = insights?.updated
        ? Date.now() - new Date(insights.updated).getTime() < 8 * 24 * 60 * 60 * 1000
        : false;
      const topInsights = (insights?.scene_insights ?? [])
        .filter((s) => s.pattern_name && s.description)
        .slice(0, 3);
      if (insightsRecent && topInsights.length > 0) {
        const lines = topInsights.map((s) => `・${s.pattern_name}: ${s.description}`);
        statsLines.push(`🎯 テンプレートシーン別パターン（上位3件）\n${lines.join("\n")}`);
      }
    } catch {
      // JSONパース失敗時はスキップ（レポート本体は送る）
    }
  }

  // 📈 学習KPI（毎日表示）: 確認済みナレッジ数・discarded数・勝ちパターン正解率・顧客反応率
  try {
    const kpiLines: string[] = [];

    // 確認済みナレッジ数
    if ((confirmedKnowledgeCount ?? 0) > 0) {
      kpiLines.push(`確認済みナレッジ: ${confirmedKnowledgeCount}件`);
    }

    // 昨日の discarded AIX 生成数
    if ((discardedAixCount ?? 0) > 0) {
      kpiLines.push(`昨日のAIX破棄数: ${discardedAixCount}件`);
    }

    // 勝ちパターン正解率（eval-winning-pattern の週次更新から）
    try {
      const wp = winPatternRow?.content ? JSON.parse(winPatternRow.content as string) : null;
      if (wp && typeof wp.accuracy === "number" && typeof wp.judged === "number" && wp.judged > 0) {
        kpiLines.push(`勝ちパターン正解率: ${Math.round(wp.accuracy * 100)}%（${wp.correct}/${wp.judged}件）`);
      }
    } catch {}

    // 顧客反応率（直近7日の aix_usage_logs から集計）
    try {
      const { data: reactionSample } = await supabase
        .from("aix_usage_logs")
        .select("customer_reacted")
        .not("customer_reacted", "is", null)
        .gte("created_at", sevenDaysAgo)
        .limit(500);
      const total7d = (reactionSample ?? []).length;
      if (total7d > 0) {
        const reacted7d = (reactionSample ?? []).filter(r => r.customer_reacted === true).length;
        kpiLines.push(`顧客反応率: ${Math.round(reacted7d / total7d * 100)}%（直近7日${total7d}件中${reacted7d}件返信）`);
      }
    } catch {}

    if (kpiLines.length > 0) {
      statsLines.push(`📈 学習KPI\n${kpiLines.map(l => `  ${l}`).join("\n")}`);
    }
  } catch (e) {
    console.error("[morning-report] learning KPI section:", e);
  }

  // 🧠 学習ヘルス（毎日表示）: 学習系Cronの実行状況 + AI質問の未回答数
  // cron_run_logs は各学習Cron（learn-trigger-rules 等）が startCronLog/finishCronLog で記録する
  try {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [{ data: cronLogs }, { count: pendingFeedbackCount }, { count: pendingBoundaryCount }, { count: pendingKnowledgeAlignCount }, { count: examples24hCount, error: examples24hErr }, { count: applyLog24hCount, error: applyLog24hErr }] = await Promise.all([
      // 週次Cron（corpus2skill 等）の判定に7日分必要なため7日窓で取得し、日次Cronは24hで判定する
      supabase
        .from("cron_run_logs")
        .select("cron_name, started_at, finished_at, ok")
        .gte("started_at", sevenDaysAgoIso)
        .order("started_at", { ascending: false })
        .limit(100),
      // AI質問（ai_feedback_items）の未回答数
      supabase
        .from("ai_feedback_items")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending"),
      // 線引き質問（aix_boundary）の未回答数（BOUNDARY-*ルール学習ループの起点。滞留すると学習が完全停止する）
      supabase
        .from("ai_feedback_items")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending")
        .eq("category", "aix_boundary"),
      // ナレッジAIXアライン未対応数（aix_feature_suggestions の knowledge_aix_align）
      supabase
        .from("aix_feature_suggestions")
        .select("*", { count: "exact", head: true })
        .eq("status", "pending")
        .eq("suggestion_type", "knowledge_aix_align"),
      // 学習ループ停止検知①: ai_reply_examples の過去24h件数（0件 = save-reply-example が沈黙 → 学習停止の疑い）
      supabase
        .from("ai_reply_examples")
        .select("id", { count: "exact", head: true })
        .gte("created_at", oneDayAgo),
      // 学習ループ停止検知②: knowledge_apply_log の過去24h件数（0件 = ナレッジ適用記録が沈黙 → RLHFループ停止の疑い）
      supabase
        .from("knowledge_apply_log")
        .select("id", { count: "exact", head: true })
        .gte("applied_at", oneDayAgo),
    ]);

    // Cron名ごとの最新実行（降順取得済みのため最初に出た行が最新）
    const latestByName = new Map<string, { started_at: string; ok: boolean | null }>();
    for (const log of cronLogs ?? []) {
      const name = (log.cron_name as string) ?? "";
      if (name && !latestByName.has(name)) {
        latestByName.set(name, { started_at: log.started_at as string, ok: log.ok as boolean | null });
      }
    }
    const cronStatus = (name: string, sinceIso: string, weeklyLabel = false): string => {
      const latest = latestByName.get(name);
      if (!latest || latest.started_at < sinceIso) return "未実行";
      if (latest.ok === false) return "エラー⚠️";
      return weeklyLabel ? "完了（週次）" : "完了";
    };

    const healthLines = [
      ` learn-trigger-rules: ${cronStatus("learn-trigger-rules", oneDayAgo)}`,
      ` update-action-confidence: ${cronStatus("update-action-confidence", oneDayAgo)}`,
      ` corpus2skill: ${cronStatus("corpus2skill", sevenDaysAgoIso, true)}`,
      ` calc-template-scene-stats: ${cronStatus("calc-template-scene-stats", sevenDaysAgoIso, true)}`,
      // H8(Fable5): brain-sweep（5分毎の脳分析バックストップ）を監視対象に追加。
      // CRON_SECRET ローテーション後の全401等、無言で死ぬと脳のバックストップ全体が停止するため
      ` brain-sweep: ${cronStatus("brain-sweep", oneDayAgo)}`,
    ];
    const pendingN = pendingFeedbackCount ?? 0;
    const feedbackLine = pendingN > 0
      ? `■ AI質問 未回答: ${pendingN}件（テンプレート画面の「❓AI質問」タブから回答できます）`
      : "■ AI質問 未回答: 0件";
    // aix_boundary（線引き質問）が滞留すると BOUNDARY-* ルール学習が完全停止するため個別に警告する
    const boundaryN = pendingBoundaryCount ?? 0;
    const boundaryLine = boundaryN > 0
      ? `⚠️ 線引き質問 未回答: ${boundaryN}件 — 回答されるまでBOUNDARY-*ルール学習が止まっています（「❓AI質問」タブから回答してください）`
      : "";
    const alignN = pendingKnowledgeAlignCount ?? 0;
    const alignLine = alignN > 0
      ? `■ ナレッジAIXアライン 未対応: ${alignN}件（改善案タブから確認できます）`
      : "■ ナレッジAIXアライン 未対応: 0件";
    // 学習ループ停止の警告（PostgRESTスキーマキャッシュ事故等でINSERTが全滅すると24h件数が0になる）
    // クエリ自体が失敗した場合は count=null → 誤警告しないためスキップ
    const loopWarnings: string[] = [];
    if (!examples24hErr && examples24hCount === 0) {
      loopWarnings.push("⚠️ 学習ループ停止の可能性: ai_reply_examples 24h=0件（save-reply-example のINSERT失敗・スキーマキャッシュ要確認）");
    }
    if (!applyLog24hErr && applyLog24hCount === 0) {
      loopWarnings.push("⚠️ 学習ループ停止の可能性: knowledge_apply_log 24h=0件（ナレッジ適用記録が止まっています）");
    }
    // 2026-10-09 RAG の見張り: match_* の ivfflat.probes が migrate-schema（毎晩 0:10）の作り直しで消えていないか（読むだけ・rag-probes-check.ts）
    {
      const probes = await checkRagProbes(supabase);
      const w = ragProbesWarningLine(probes);
      if (w) { loopWarnings.push(w); console.warn(JSON.stringify({ tag: "rag:probes-missing", funcs: probes.status === "missing" ? probes.funcs : [] })); }
      else if (probes.status === "unknown") console.warn(JSON.stringify({ tag: "rag:probes-check-failed", error: probes.error }));
    }
    // 2026-10-17 要る関数・トリガーの見張り: migrate-schema の作り直しの途中で止まって消えていないか（読むだけ・schema-objects-check.ts）。
    //   結果は cron_run_logs（schema-objects-check）に毎朝1行（足りなければ ok=false）
    {
      const logId = await startCronLog("schema-objects-check");
      const so = await checkSchemaObjects(supabase);
      const w = schemaObjectsWarningLine(so);
      if (w) { loopWarnings.push(w); console.warn(JSON.stringify({ tag: "schema:objects-missing", ...(so.status === "missing" ? { funcs: so.funcs, triggers: so.triggers } : {}) })); }
      await finishCronLog(logId, so.status === "ok", so as unknown as Record<string, unknown>,
        so.status === "missing" ? w : so.status === "unknown" ? so.error : undefined);
    }
    // 2026-10-20 見張りの控えの止まり（line-watch-scope.findCaptureStalls・読むだけ）: 昨日の営業時間（JST 10〜20）にブレインは動いているのに
    //   line_watch_turns の下書き・判断の欄が2時間以上埋まらなかった区間（10/12〜10/15 の約60時間の止まりは誰も気づかなかった）。
    //   LINE（このグループ）に出す（既定 on・竹内さん 10/21 OK・止める LINE_WATCH_STALL_ALERT=off）。毎晩の line-watch-daily は常に記録する（cron_run_logs・画面）
    if (watchStallAlertEnabled()) {
      try {
        const st = await checkCaptureStalls(supabase, { fromMs: Date.now() - 24 * 3600_000, toMs: Date.now() });
        if (st.line) { loopWarnings.push(st.line); console.warn(JSON.stringify({ tag: "line-watch:capture-stall", stalls: st.stalls })); }
      } catch (e) { console.warn(JSON.stringify({ tag: "line-watch:capture-stall-check-failed", error: e instanceof Error ? e.message : String(e) })); }
    }
    const loopWarningBlock = loopWarnings.length > 0 ? `\n${loopWarnings.join("\n")}` : "";
    statsLines.push(`🧠 学習ヘルス\n■ 直近24h学習Cron:\n${healthLines.join("\n")}\n${feedbackLine}${boundaryLine ? `\n${boundaryLine}` : ""}\n${alignLine}${loopWarningBlock}`);
  } catch (e) {
    console.error("[morning-report] learning health section:", e);
  }

  // 2026-10-18 竹内さん 10/18 OK「毎晩の自己点検を朝の報告に載せる」: 夜中の scripts/brain-self-review.ts --nightly が書いた表を読む
  //   （表が無い・直近2日に無い時は出さない・読むだけ・self-review-morning.ts）。戻す MORNING_SELF_REVIEW=off
  try {
    const sr = await loadSelfReviewSection(supabase);
    if (sr) statsLines.push(sr);
  } catch (e) {
    console.error("[morning-report] self-review section:", e);
  }

  const statsBlock = statsLines.length > 0
    ? `\n\n——————\n\n📊 統計サマリー\n\n${statsLines.join("\n")}`
    : "";

  const sections: string[] = [];
  // 2026-10-21 竹内さんの決定（f87ccb7e）「被っているの全部こっちに置き換える」: 【やることリスト】（cron/staff-todo-list・10:30〜20:30 の1時間ごと）が
  //   お客様との約束・AIX要対応・未返信を持つので、この朝の報告では出さない（line_tasks の残り・今日物件を出すべきお客さん＝ターゲットは今のまま）。
  //   戻す: STAFF_TODO_LIST=off
  const todoOn = staffTodoListEnabled();
  if (todoOn) sections.push("📝 お客様との約束・AIX要対応・未返信は【やることリスト】（10:30〜20:30 の1時間ごと）にまとめてお送りします");

  // ⓪ お客様との約束（【必ず】）で、まだ履行していないもの（2026-09-16 竹内「連絡漏れが多い」）
  //   送信時の記録から決定論で置いた行。時刻が過ぎても自動では消えず、物件送付・御見積書送付・確認結果の報告で完了になる
  if (!todoOn) try {
    //   7日以内は1件ずつ（line_tasks の放置40件のように先頭に固定されないため上限30）。
    //   2026-09-16 竹内（𝒮❦ 事例）「絶対に逃さない」: 7日超も黙って落とさず件数だけ末尾に出す（カレンダーには残っている）
    const { data: mustRows } = await supabase
      .from("calendar_events")
      .select("id, title, start_at, notes")
      .eq("is_done", false)
      .like("notes", "【必ず】%")
      .neq("event_type", "viewing")
      .order("start_at", { ascending: true })
      .limit(80);
    const allRows = (mustRows ?? []) as Array<{ id: number; title: string; start_at: string; notes: string | null }>;
    // 2026-10-01 竹内（和樹事例）: 新着待ち・お客様待ち・時期待ちの約束（期日なし・promise-timing）は未履行の一覧に混ぜず件数だけ添える
    const waits = allRows.filter((m) => isWaitPromiseNotes(m.notes));
    const all = allRows.filter((m) => !isWaitPromiseNotes(m.notes));
    const cutoff = Date.now() - 7 * 86_400_000;
    const musts = all.filter((m) => new Date(m.start_at).getTime() >= cutoff).slice(0, 30);
    const stale = all.filter((m) => new Date(m.start_at).getTime() < cutoff);
    if (musts.length > 0 || stale.length > 0) {
      const lines = musts.map((m, i) => {
        const aix = (m.notes ?? "").split("\n").find((l) => l.startsWith("AIX: "))?.replace(/^AIX: /, "").replace(/を送ったら完了$/, "") ?? "";
        return `${i + 1}. ${m.title}（${relTime(m.start_at)}に約束）${aix ? `→ ${aix}` : ""}`;
      });
      // 2026-10-08: 連絡の日の約束（【連絡日】・contact-promise）はその日より前は待ちの約束。数を分けて出す
      const contactWaits = waits.filter((m) => /【連絡日 /.test((m.notes ?? "").split("\n")[0] ?? "")).length;
      if (waits.length - contactWaits > 0) lines.push(`🆕 新着が出たら送る約束 ${waits.length - contactWaits}件（期日なし・物件を送ったら完了）`);
      if (contactWaits > 0) lines.push(`📅 連絡の日の約束（まだ先） ${contactWaits}件（その日になったら上の一覧とターゲットに出る）`);
      if (stale.length > 0) lines.push(`⚠ 7日超の約束 ${stale.length}件（カレンダーで確認: ${stale.slice(0, 3).map((m) => m.title).join("・")}${stale.length > 3 ? " 他" : ""}）`);
      sections.push(`🔴 お客様との約束・未履行（${musts.length + stale.length}件）\n\n${lines.join("\n")}`);
    }
  } catch (e) {
    console.error("[morning-report] must-promise section:", e);
  }

  // ① 未完了タスク
  // 2026-10-08 竹内さんの決定1「タスクは、ブレインの判断（AIX要対応）から作る形に一本化する」:
  //   やること＝ブレインの AIX要対応（aix_action_items の pending）＋ブレインが置いた／スタッフが手で作った やること（7日以内）。
  //   7日より前の pending（語で作られた残り）は件数だけ（片付けの SQL は scripts/cleanup-stale-line-tasks-2026-10-08.sql）。戻す: BRAIN_TASKS_ONLY=off
  const brainTasks = flagOn(process.env.BRAIN_TASKS_ONLY);
  const staleCutoffMs = Date.now() - 7 * 86_400_000;
  const allTasks = pendingTasks ?? [];
  const tasks = brainTasks ? allTasks.filter((t) => Date.parse(t.created_at as string) >= staleCutoffMs) : allTasks;
  const staleTaskCount = allTasks.length - tasks.length;
  if (brainTasks && !todoOn) {
    try {
      const { data: items } = await supabase.from("aix_action_items")
        .select("customer_name, action, check_pattern, notified_at, created_at")
        .eq("status", "pending").order("created_at", { ascending: true }).limit(50);
      const rows = (items ?? []) as Array<{ customer_name: string | null; action: string; check_pattern: string | null; notified_at: string | null; created_at: string }>;
      if (rows.length > 0) {
        const lines = rows.map((r, i) => `${i + 1}. ${r.customer_name ?? "不明"}さん → ${aixButtonText(r.action, r.check_pattern)}（${relTime(r.notified_at ?? r.created_at)}～）`);
        sections.push(`🧠 ブレインの AIX要対応（${rows.length}件）\n\n${lines.join("\n")}`);
      }
    } catch (e) {
      console.error("[morning-report] aix items section:", e);
    }
  }
  if (brainTasks && staleTaskCount > 0 && tasks.length === 0) sections.push(`📋 7日より前の未完了タスク ${staleTaskCount}件（語で作られた残り・片付け待ち）`);
  if (tasks.length > 0) {
    const TASK_EMOJI: Record<string, string> = { property_check: "🔍", property_send: "🏠", estimate_sheet: "📋" };
    const TASK_LABEL: Record<string, string> = { property_check: "物件確認", property_send: "物件出し", estimate_sheet: "見積書対応" };
    const lines = tasks.map((t, i) =>
      `${i + 1}. ${TASK_EMOJI[t.task_type as string] ?? "📋"} ${t.customer_name ?? "不明"}さん — ${TASK_LABEL[t.task_type as string] ?? t.task_type}（${relTime(t.created_at as string)}～）`
    );
    if (brainTasks && staleTaskCount > 0) lines.push(`（ほかに7日より前の残り ${staleTaskCount}件）`);
    sections.push(`📋 未完了タスク（${tasks.length}件）\n\n${lines.join("\n")}`);
  }

  // ② 未返信
  const unreplied = unrepliedConvs ?? [];
  if (unreplied.length > 0 && !todoOn) {
    const lines = unreplied.map((c, i) => {
      const acct = ACCOUNT_LABEL[(c.account as string) ?? "sumora"] ?? "スモラ";
      return `${i + 1}. ${c.customer_name ?? "名称未設定"}さん（${acct}）— ${relTime(c.updated_at as string)}`;
    });
    sections.push(`💬 未返信のお客さん（${unreplied.length}件）\n\n${lines.join("\n")}`);
  }

  // ③ 今日物件を出すべき顧客
  const needsProp = (hotCustomers ?? []).filter((c) => {
    if (c.status === "new_inquiry") return true;
    if (c.status === "hot") {
      return !c.last_property_sent_at || new Date(c.last_property_sent_at as string) < todayStart;
    }
    return false;
  });

  if (needsProp.length > 0) {
    const lines = needsProp.map((c, i) => {
      const last = c.last_property_sent_at ? relTime(c.last_property_sent_at as string) : "未送信";
      const tag = c.status === "new_inquiry" ? "新規" : "毎日出し";
      return `${i + 1}. 🔥 ${c.customer_name ?? "不明"}さん（${tag}）— ${last}`;
    });
    sections.push(`🏠 今日物件を出すべきお客さん（${needsProp.length}件）\n\n${lines.join("\n")}`);
  }

  // B06: 主要データクエリの失敗数を集計（3件以上失敗時は偽陰性「ゼロです🎉」を防ぐ）
  const mainQueryErrors = [tasksErr, unrepliedErr, hotErr].filter(Boolean).length;
  const errorWarning = mainQueryErrors >= 3
    ? "\n\n⚠️ データ取得に失敗しました。実際のタスクは確認してください。"
    : mainQueryErrors > 0
    ? `\n\n⚠️ 一部データの取得に失敗しました（${mainQueryErrors}件）。`
    : "";

  const text = sections.length === 0
    ? `🌅 おはようございます！\n今日は未完了タスク・未返信ともにゼロです🎉\n引き続きよろしくお願いします！${statsBlock}${attributionLine}${errorWarning}`
    : `🌅 おはようございます！今日のタスクレポートです\n\n${sections.join("\n\n——————\n\n")}${statsBlock}\n\n全員対応よろしくお願いします！${attributionLine}${errorWarning}`;

  // LINEのtextメッセージ上限は5000字。超過時は切り詰めて送信（保険）
  const safeText = text.length > 4900 ? text.slice(0, 4900) + "\n…（以下省略）" : text;

  try {
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: groupId, messages: [{ type: "text", text: safeText }] }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("[morning-report] LINE push failed:", res.status, body);
      return NextResponse.json({ ok: false, error: body }, { status: 500 });
    }
  } catch (err) {
    console.error("[morning-report] LINE push error:", err);
    return NextResponse.json({ ok: false, error: "LINE push failed" }, { status: 500 });
  }

  // 2026-12-23 竹内さん「改善した内容を従業員にも教える…売上番長のところで共有っていうのを毎日1回」: 朝の報告の後に【改善の共有】を2通目で送る
  //   （app/lib/daily-improve-share.ts・DB の事実だけ・1日1回・止める DAILY_IMPROVE_SHARE=off）。失敗しても朝の報告は成功のまま
  let improveShare: { sent: boolean; reason: string } | { error: string };
  try { const r = await sendDailyImproveShare(supabase, { groupId, token }); improveShare = { sent: r.sent, reason: r.reason }; }
  catch (e) { improveShare = { error: e instanceof Error ? e.message : String(e) }; }

  await finishCronLog(runLogId, true, { tasks: tasks.length, unreplied: unreplied.length, needsProp: needsProp.length, improveShare });
  return NextResponse.json({ ok: true, tasks: tasks.length, unreplied: unreplied.length, needsProp: needsProp.length, improveShare });
}
