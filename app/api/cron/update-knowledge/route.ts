import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { runKnowledgeCleanup } from "@/app/lib/knowledge-cleanup";
import { withCronLog } from "@/app/lib/cron-log-wrap";
// 2026-09-29 API 費用の調査: 名札だけ付ける（動きは変えない）
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import { generateEmbedding, upsertKnowledge, buildKnowledgeEmbeddingInput } from "@/app/lib/knowledge-utils";
import { isUsableExampleText } from "@/app/lib/example-hygiene";
import { loadBlockedItems, recordAttemptFailure, markAttemptDone } from "@/app/lib/llm-job-attempts";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
import { updateKnowledgeBudgetOn, UPDATE_KNOWLEDGE_BUDGET, canStartWithin, updateKnowledgeUnusedMarkOn } from "@/app/lib/cron-time-budget";

// 2026-12-31 統括役（#2165 の続き・同じ型「上限の手前で走る cron」）: 60 → 120。中の時間の枠（UPDATE_KNOWLEDGE_BUDGET 25秒・40秒）で
//   12/24 からの8回は止められていないが、いつも上限の8〜9割（平均 48.8秒・最長 54.5秒）で走り、12/18・12/19・12/23 は 60 秒で止められた。
//   枠は固定の値で上限を読まない＝上げてもやる量は同じ（1つの読みが長引いた時に止められない余裕だけ）。試験 cron-time-budget（成功した一番長い回の2倍以上）
export const maxDuration = 120;

// Vercel cronは Authorization: Bearer <CRON_SECRET> を自動付与
async function callHaiku(prompt: string): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s/g, "");
  if (!apiKey) return "";
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        ...sumoraLlmMarks("learn_update_knowledge"),
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 1024,
        messages: [{ role: "user", content: prompt }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return "";
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    return data.content?.find((b) => b.type === "text")?.text?.trim() || "";
  } catch {
    return "";
  }
}

// 2026-09-14: 結果を「読めたか」も返す。読めたが全部が既存と統合・重複（inserted 0）の例文は source_example_id が付かず、
//   毎日同じ例文を Haiku に送り直していた → 読めたら llm_job_attempts に処理済みの印、読めなければ失敗を数える（3回で外す）
const UPDATE_KNOWLEDGE_JOB = "update-knowledge";

async function analyzeOneTracked(exampleId: string, conversationState: string, customerMessage: string, sentReply: string): Promise<number> {
  const r = await analyzeOne(exampleId, conversationState, customerMessage, sentReply);
  if (r.ok) await markAttemptDone(UPDATE_KNOWLEDGE_JOB, exampleId);
  else await recordAttemptFailure(UPDATE_KNOWLEDGE_JOB, exampleId, r.error ?? "failed");
  return r.inserted;
}

async function analyzeOne(exampleId: string, conversationState: string, customerMessage: string, sentReply: string): Promise<{ inserted: number; ok: boolean; error?: string }> {
  const text = await callHaiku(`以下のLINE賃貸営業のやりとりを深く分析してください。

【お客様のメッセージ】
${customerMessage}

【スモラスタッフの返信】
${sentReply}

以下の4点を抽出してください。JSONのみで返答（説明不要）：
{
  "situation": "この状況を一言で表す（例：初めての条件共有、物件への反応など）",
  "pattern": "この状況でのベストな返し方の原則（具体的に・1〜2文）",
  "style_elements": ["口調・文体の特徴を3〜5点（例：お客様名を呼ぶ、絵文字を使う、etc.）"],
  "key_phrases": ["この返信で使われている再利用可能なフレーズ（1〜3個）"],
  "principle": "この返信が優れている核心的な理由（1文）"
}`);

  if (!text) return { inserted: 0, ok: false, error: "empty response" };
  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { inserted: 0, ok: false, error: `no json: ${text.slice(0, 80)}` };
    const analysis = JSON.parse(match[0]) as {
      situation: string; pattern: string;
      style_elements: string[]; key_phrases: string[]; principle: string;
    };
    const entries = [
      { category: "pattern" as const,    title: analysis.situation,          content: analysis.pattern,    importance: 7 },
      // principle は importance=9 で保存する（generate-reply の fetchKnowledge は principle を
      // importance>=9 の保証バケットでのみ注入するため、8 だとプロンプトに一切届かず死蔵される）
      // 2026-10-14 区切り4 #9: この principle は1通への評価文（「〜している」）＝決まりではない。重さを 9→6 に下げ、ブレインの【重要原則】と返信の RAG（principle 8〜9）に入れない
      //   （ブレイン・生成は principle-eval.isEvaluativePrinciple でも外す）。戻す UPDATE_KNOWLEDGE_PRINCIPLE_IMP=9
      { category: "principle" as const,  title: `原則：${analysis.situation}`, content: analysis.principle,  importance: Number(process.env.UPDATE_KNOWLEDGE_PRINCIPLE_IMP ?? "") >= 1 ? Number(process.env.UPDATE_KNOWLEDGE_PRINCIPLE_IMP) : 6 },
      ...analysis.style_elements.map((el) => ({ category: "style" as const, title: "口調・スタイル", content: el, importance: 6 })),
      ...analysis.key_phrases.map((p)  => ({ category: "phrase" as const,   title: "フレーズ",      content: p,  importance: 6 })),
    ];
    let inserted = 0;
    for (const entry of entries) {
      const embeddingInput = buildKnowledgeEmbeddingInput({
        content: entry.content,
        conversation_state: conversationState || undefined,
      });
      const embedding = embeddingInput ? await generateEmbedding(embeddingInput) : null;
      const result = await upsertKnowledge(supabase, {
        ...entry,
        conversation_state: conversationState || undefined,
        source_example_id: exampleId,
        ...(embedding ? { embedding } : {}),
      });
      if (result.result === "inserted") inserted++;
    }
    return { inserted, ok: true };
  } catch (e) { return { inserted: 0, ok: false, error: e instanceof Error ? e.message : String(e) }; }
}

async function handleGET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  // 2026-11-22 作業員N2（台帳 #592・UPDATE_KNOWLEDGE_TIME_BUDGET=on・既定 off）: 60秒で毎晩切れ、後ろの片付けが 8/18 から回っていない → 時間の残りで次を始めるか決める
  const startMs = Date.now();
  const budgetOn = updateKnowledgeBudgetOn();
  let stoppedEarly = false;
  try {
    // 2026-11-20 作業員H: 小さな表（knowledge_usage）に足した使用回数を、used_count=0 の行を消す前に書き戻す（KNOWLEDGE_USAGE_TABLE・on・off に関係なく毎晩）
    //   ⚠ 下の早めの return（☆つき例文が無い時）より前に置く
    {
      const { foldKnowledgeUsage, FOLD_PLAN } = await import("@/app/lib/knowledge-usage");
      // 2026-12-24 統括役（KB b072a32c）: ここは5秒まで（この仕事は60秒で切れる晩がある）。残りは 02:15 の書き戻しだけの回（/api/cron/fold-knowledge-usage）
      const f = await foldKnowledgeUsage((fn, args) => supabase.rpc(fn, args), FOLD_PLAN.inNightly);
      console.log(JSON.stringify({ tag: "update-knowledge:fold-usage", folded: f.folded, rounds: f.rounds, error: f.error }));
      // 2026-11-21 作業員H（統括役）: 畳んだ件数を cron_run_logs にも残す（ログは流れて消える・毎朝の確かめで件数を数える）。書けなくても本筋は止めない
      try {
        const at = new Date().toISOString();
        await supabase.from("cron_run_logs").insert({ cron_name: "update-knowledge:fold-usage", started_at: at, finished_at: at, ok: !f.error, result_json: { folded: f.folded, rounds: f.rounds }, ...(f.error ? { error_message: String(f.error).slice(0, 500) } : {}) });
      } catch { /* 記録だけ */ }
    }
    // 未処理の☆つき例文を取得
    const { data: examples } = await supabase
      .from("ai_reply_examples")
      .select("id, conversation_id, conversation_state, customer_message, sent_reply")
      .eq("is_starred", true)
      .eq("entry_source", "line_reply")
      .order("created_at", { ascending: false })
      .limit(1000);

    if (!examples || examples.length === 0) {
      return NextResponse.json({ ok: true, message: "no starred examples" });
    }

    // 処理済みIDをページネーションで全取得
    const processedIds = new Set<string>();
    let page = 0;
    while (true) {
      const { data } = await supabase
        .from("ai_reply_knowledge")
        .select("source_example_id")
        .not("source_example_id", "is", null)
        .range(page * 1000, page * 1000 + 999);
      if (!data || data.length === 0) break;
      data.forEach((r) => { if (r.source_example_id) processedIds.add(r.source_example_id as string); });
      if (data.length < 1000) break;
      page++;
    }

    // 2026-09-11 データ衛生: 生成失敗文・テスト送信からナレッジを作らない（失敗文由来の差分学習11行の再発防止）
    // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
    const notInKnowledge = examples.filter((ex) => !processedIds.has(ex.id as string) && isUsableExampleText(ex.sent_reply as string)
      && !isTestConversation(ex.conversation_id as string | null));
    // 処理済みの印（統合・重複で新しい行が無かった物）と3回失敗した物を外す
    const blocked = await loadBlockedItems(UPDATE_KNOWLEDGE_JOB, notInKnowledge.map((ex) => ex.id as string));
    const unprocessed = notInKnowledge.filter((ex) => !blocked.has(ex.id as string));
    const toProcess = unprocessed.slice(0, 15);

    let totalAdded = 0;
    for (let i = 0; i < toProcess.length; i += 3) {
      if (budgetOn && !canStartWithin(startMs, Date.now(), UPDATE_KNOWLEDGE_BUDGET.nextChunkUntilMs)) { stoppedEarly = true; break; }
      const chunk = toProcess.slice(i, i + 3);
      const results = await Promise.all(
        chunk.map((ex) => analyzeOneTracked(
          ex.id as string,
          (ex.conversation_state as string) || "first_reply",
          ex.customer_message as string,
          ex.sent_reply as string,
        ))
      );
      totalAdded += results.reduce((s, n) => s + n, 0);
    }

    // 処理後に自動クリーンアップ
    const cleanup = toProcess.length > 0 && (!budgetOn || canStartWithin(startMs, Date.now(), UPDATE_KNOWLEDGE_BUDGET.cleanupUntilMs)) ? await runKnowledgeCleanup() : null;

    // 未使用エントリ自動削除
    // 差分学習・修正対比・importance>=9 は削除しない（最重要知識）
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

    // 2026-11-22 作業員N2（統括役の決め・UPDATE_KNOWLEDGE_UNUSED_MARK=on・既定 off）: 消さずに印（hypothesis_status=rejected・rejection_reason=unused_30d／unused_90d）を付ける。
    //   印の付いた行は match_reply_knowledge などの読みから外れる（analyze-diffs の stale decay と同じ印）。戻す時は rejection_reason で選んで hypothesis に戻せる。
    //   確かめ済み（confirmed）と既に印のある行は触らない。8/18 から止まっていた分（3,646行）を一度に消すのは戻せない＝竹内さんに聞くまで物理削除は on にしない
    const markOn = updateKnowledgeUnusedMarkOn();
    const unusedRows = async (imp: { lte?: number; eq?: number }, beforeIso: string, reason: string): Promise<Array<{ id: string }> | null> => {
      if (markOn) {
        let q = supabase.from("ai_reply_knowledge").update({ hypothesis_status: "rejected", rejection_reason: reason });
        q = imp.lte != null ? q.lte("importance", imp.lte) : q.eq("importance", imp.eq ?? 7);
        const { data } = await q.eq("used_count", 0)
          .not("title", "ilike", "%差分学習%").not("title", "ilike", "%修正対比%")
          .not("hypothesis_status", "in", "(confirmed,rejected)")
          .lt("created_at", beforeIso).select("id");
        return (data ?? null) as Array<{ id: string }> | null;
      }
      let d = supabase.from("ai_reply_knowledge").delete();
      d = imp.lte != null ? d.lte("importance", imp.lte) : d.eq("importance", imp.eq ?? 7);
      const { data } = await d.eq("used_count", 0)
        .not("title", "ilike", "%差分学習%").not("title", "ilike", "%修正対比%")
        .lt("created_at", beforeIso).select("id");
      return (data ?? null) as Array<{ id: string }> | null;
    };

    // importance<=6（style・低品質フレーズ）: 30日未使用で削除（mark=on は印）
    const lowDeleted = await unusedRows({ lte: 6 }, thirtyDaysAgo, "unused_30d");

    // importance=7（通常パターン・フレーズ）: 90日未使用で削除（mark=on は印）
    // importance=8 は analyze-diffs の stale decay（lte("importance", 8)）に委任（F09 統一）
    const midDeleted = await unusedRows({ eq: 7 }, ninetyDaysAgo, "unused_90d");

    const unusedDeletedCount = (lowDeleted?.length ?? 0) + (midDeleted?.length ?? 0);

    // ③ pending TTL: 14日超 pending の knowledge_apply_log を expired に更新
    // （評価されないまま滞留したログが後日のフィードバックで誤って correct/wrong に塗られるのを防止）
    // ※ knowledge_apply_log のタイムスタンプ列は applied_at（created_at は存在しない）
    let ttlExpiredCount: number | null = null;
    const expiredBefore = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
    const { error: ttlErr, count: ttlCount } = await supabase
      .from("knowledge_apply_log")
      .update({ result: "expired" }, { count: "exact" })
      .eq("result", "pending")
      .lt("applied_at", expiredBefore);
    if (ttlErr) {
      console.warn("[update-knowledge] apply_log TTL失敗:", ttlErr.message);
    } else {
      ttlExpiredCount = ttlCount ?? 0;
    }

    // H-1: 30日以上 pending のままの ai_feedback_items を dismissed に自動expire
    // （morning-report でも同処理を行っているが、レポートcron障害時の保険としてここでも実行。冪等）
    const { error: expireErr } = await supabase
      .from("ai_feedback_items")
      .update({ status: "dismissed" })
      .eq("status", "pending")
      .lt("created_at", new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString());
    if (expireErr) console.warn("[update-knowledge] ai_feedback_items expire失敗:", expireErr.message);

    return NextResponse.json({
      ok: true,
      newly_processed: toProcess.length,
      remaining: unprocessed.length - toProcess.length,
      knowledge_entries_added: totalAdded,
      cleanup,
      unused_deleted: markOn ? 0 : unusedDeletedCount,
      ...(markOn ? { unused_marked: unusedDeletedCount } : {}),
      apply_log_expired: ttlExpiredCount,
      ...(budgetOn ? { time_budget: { stopped_early: stoppedEarly, elapsed_ms: Date.now() - startMs } } : {}),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[cron/update-knowledge] error:", msg);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
export const GET = withCronLog("update-knowledge", handleGET);
