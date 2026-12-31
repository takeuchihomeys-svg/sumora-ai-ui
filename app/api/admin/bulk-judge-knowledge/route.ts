import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
// 2026-09-29 API 費用の調査: ナレッジの一括判定の Sonnet（7日で200回・$1.2）が名前なしだった → 名札だけ付ける
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import { canInsertAiQuestion, buildRuleConflictQuestion } from "@/app/lib/ai-feedback-guard";
import { loadBlockedItems, recordAttemptFailure } from "@/app/lib/llm-job-attempts";
import { withCronLog } from "@/app/lib/cron-log-wrap";

export const maxDuration = 300; // Vercel Pro: 5分まで延長
const JUDGE_JOB = "bulk-judge-knowledge";

const BATCH_SIZE = 10; // parallel Haiku calls per batch
const MAX_AI_QUESTIONS = 100; // AI質問登録の上限

async function handleCronGET(req: NextRequest) {
  // Auth check: Authorization: Bearer（Vercel cron が自動付与）/ x-cron-secret ヘッダー / ?secret= の3方式対応
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  const secret = req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secret");
  const bearerOk = !!cronSecret && authHeader === `Bearer ${cronSecret}`;
  if (!cronSecret || (!bearerOk && secret !== cronSecret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // ページング: 1回の呼び出しで処理する件数 (default 200)
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get("limit") ?? "200"), 300);
  const offset = parseInt(req.nextUrl.searchParams.get("offset") ?? "0");

  // 1. Fetch hypothesis items (importance>=8, not phrase, not judged in last 14 days) with paging
  const cutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  // 2026-09-14: 判定できなかった物（API エラー・中断・JSON が読めない）は last_judged_at が付かず、毎週同じ上位の物を送り直していた。
  //   3回失敗した物は外し（llm_job_attempts）、外した分だけ後ろの物に回す（多めに取ってから外す）
  const { data: fetched } = await supabase
    .from("ai_reply_knowledge")
    .select("id, title, content, category, conversation_state, importance, correct_count, wrong_count, apply_count")
    .eq("hypothesis_status", "hypothesis")
    .neq("category", "phrase")
    .gte("importance", 8)
    .or(`last_judged_at.is.null,last_judged_at.lt.${cutoff}`)
    .order("importance", { ascending: false })
    .order("id", { ascending: true })
    .range(offset, offset + limit + 300 - 1);
  const blockedIds = await loadBlockedItems(JUDGE_JOB, (fetched ?? []).map((r) => r.id as string));
  const items = (fetched ?? []).filter((r) => !blockedIds.has(r.id as string)).slice(0, limit);

  if (!items || items.length === 0) {
    return NextResponse.json({ ok: true, message: "no items to process" });
  }

  // 2. Get existing confirmed rules for context (per conversation_state)
  const stateMap: Record<string, Array<{ title: string; content: string }>> = {};

  // 3. Batch process with Sonnet
  const confirmed: string[] = [];
  const judgedIds: string[] = [];
  const questions: Array<{
    id: string;
    title: string;
    content: string;
    category: string;
    conversation_state: string | null;
    importance: number;
    correct_count: number;
    wrong_count: number;
    apply_count: number;
    reason: string;
    verdict: string;
    prediction: string;
  }> = [];

  // Process in batches of BATCH_SIZE
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const batch = items.slice(i, i + BATCH_SIZE);

    const results = await Promise.allSettled(batch.map(async (item) => {
      // Get existing confirmed rules for this state (cache per state)
      const state = (item.conversation_state as string) ?? "";
      if (!stateMap[state]) {
        const { data: existing } = await supabase
          .from("ai_reply_knowledge")
          .select("title, content")
          .eq("hypothesis_status", "confirmed")
          .eq("conversation_state", state)
          .order("importance", { ascending: false })
          .limit(3);
        stateMap[state] = (existing ?? []).map(r => ({ title: r.title as string, content: String(r.content) }));
      }

      const existingText = stateMap[state].map((r, idx) => `${idx + 1}. ${r.title}: ${r.content}`).join("\n") || "（なし）";
      const imp = (item.importance as number) ?? 7;
      const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s/g, "");
      if (!apiKey) return { id: item.id as string, verdict: "skip" as const, reason: "no api key" };

      // 2026-09-14: 10秒の中断は応答の途中で切れやすく（切れた分も課金され得る）、思考を省略すると 500 の枠を思考が使う → 思考を止めて25秒
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(25_000),
        headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", ...sumoraLlmMarks("knowledge_bulk_judge") },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: 500,
          thinking: { type: "disabled" },
          messages: [{
            role: "user",
            content: `賃貸仲介AIのナレッジ品質審査員として判定してください。
フェーズ: ${item.conversation_state ?? "不明"} / 重要度: ${imp}
タイトル: ${item.title}
内容: ${String(item.content).slice(0, 200)}
既存確定ルール: ${existingText}
JSONのみ回答: {"verdict":"confirm"|"question"|"contradiction","reason":"何が問題か・竹内さんに何を確認すればよいかを60字以内で具体的に","prediction":"このナレッジを使う具体的な場面・お客様の発言例・AIの返信例を80字以内で推測"}`,
          }],
        }),
      });

      if (!res.ok) return { id: item.id as string, verdict: "skip" as const, reason: "api error" };
      const data = await res.json() as { content?: Array<{ type: string; text?: string }> };
      const text = data.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "";
      const match = text.match(/\{[\s\S]*\}/);
      if (!match) return { id: item.id as string, verdict: "skip" as const, reason: "parse error" };
      const parsed = JSON.parse(match[0]) as { verdict?: string; reason?: string; prediction?: string };
      return {
        id: item.id as string,
        title: item.title as string,
        content: String(item.content),
        category: item.category as string,
        conversation_state: item.conversation_state as string | null,
        importance: imp,
        correct_count: (item.correct_count as number) ?? 0,
        wrong_count: (item.wrong_count as number) ?? 0,
        apply_count: (item.apply_count as number) ?? 0,
        verdict: (parsed.verdict ?? "skip") as string,
        reason: parsed.reason ?? "",
        prediction: parsed.prediction ?? "",
      };
    }));

    for (let ri = 0; ri < results.length; ri++) {
      const r = results[ri];
      // 判定できなかった物（中断・JSON 解析の例外＝rejected／API エラー・読めない＝skip）は失敗を数える（3回で外す）
      if (r.status === "rejected") {
        await recordAttemptFailure(JUDGE_JOB, batch[ri].id as string, String(r.reason).slice(0, 200));
        continue;
      }
      if (r.value && r.value.verdict === "skip" && r.value.reason !== "no api key") {
        await recordAttemptFailure(JUDGE_JOB, r.value.id, r.value.reason ?? "skip");
      }
      if (r.status === "fulfilled" && r.value) {
        const v = r.value;
        if (v.verdict !== "skip") judgedIds.push(v.id);
        if (v.verdict === "confirm") {
          const vConfirmed = v as { importance?: number; correct_count?: number };
          if ((vConfirmed.importance ?? 0) >= 9 && (vConfirmed.correct_count ?? 0) >= 2) {
            confirmed.push(v.id);
          } else {
            // 条件未満はAI質問に回す
            questions.push({ ...v, verdict: "question", reason: "AIが確認OK判定だが実績不足（importance<9 または correct_count<2）" } as typeof questions[0]);
          }
        } else if (v.verdict === "question" || v.verdict === "contradiction") {
          questions.push({ ...v, verdict: v.verdict } as typeof questions[0]);
        }
      }
    }

    // Small pause between batches to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 200));
  }

  // 4. Auto-confirm clear ones
  let confirmedCount = 0;
  for (const id of confirmed) {
    const { error } = await supabase.from("ai_reply_knowledge").update({ hypothesis_status: "confirmed" }).eq("id", id);
    if (!error) {
      const { data: row } = await supabase.from("ai_reply_knowledge").select("id, title, content, conversation_state, importance").eq("id", id).single();
      if (row) {
        confirmedCount++;
      }
    }
  }

  // Update last_judged_at for all judged items to prevent re-review within 14 days
  if (judgedIds.length > 0) {
    await supabase.from("ai_reply_knowledge").update({ last_judged_at: new Date().toISOString() }).in("id", judgedIds);
  }

  // 5. Deduplicate questions: group by conversation_state + category
  //    Within each group, merge questions with similar titles (keyword overlap)
  const deduped: typeof questions = [];
  const seen = new Set<string>();

  // Sort by importance DESC first
  questions.sort((a, b) => b.importance - a.importance);

  for (const q of questions) {
    // Dedup key: conversation_state + category + first 15 chars of title
    const titleKey = (q.title ?? "").replace(/[「」・]/g, "").slice(0, 15);
    const key = `${q.conversation_state ?? "null"}:${q.category}:${titleKey}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(q);
    if (deduped.length >= MAX_AI_QUESTIONS) break;
  }

  // 6. Register to ai_feedback_items
  // pending 上限チェック（60件以上なら起票スキップ）
  const canInsert = await canInsertAiQuestion();
  let questionCount = 0;
  if (!canInsert) {
    console.log("[bulk-judge-knowledge] AI質問pending上限に達しているため起票スキップ");
  }
  for (const q of deduped) {
    if (!canInsert) break;
    const categoryVal = q.verdict === "contradiction" ? "knowledge_gap" : "prompt_ambiguity";
    const contentPreview = String(q.content ?? "");
    const phase = q.conversation_state ?? "不明";
    const reason = q.reason || "内容の妥当性を確認したい";
    const state = q.conversation_state ?? "";
    const existingRules = (stateMap[state] ?? []).map((r, i) => `【ルール${i + 1}】「${r.title}」\n${r.content}`).join("\n\n");

    const questionText = q.verdict === "contradiction"
      ? buildRuleConflictQuestion({
          markerPrefix: `[knowledge_id:${q.id}]`,
          newRule: {
            title: q.title,
            content: contentPreview,
            phase: q.conversation_state ?? "不明",
            importance: q.importance,
            applyCount: q.apply_count,
            correctCount: q.correct_count,
            wrongCount: q.wrong_count,
          },
          existingRulesText: existingRules,
          conflictReason: reason,
        })
      : `[knowledge_id:${q.id}]

竹内さん、判断をお願いします。

■ 今回確認するルール
タイトル：「${q.title}」
フェーズ：${q.conversation_state ?? "不明"}
重要度：${q.importance}点 ／ 適用 ${q.apply_count}回 ／ 正解 ${q.correct_count}回・誤答 ${q.wrong_count}回

ルール内容：
${contentPreview}

■ AIがこのルールを使おうとしている場面
${q.prediction || "（予測できませんでした）"}

■ AIが自動で判断できなかった理由
${reason}

■ 質問
この場面でこのルールを使ってよいですか？

① 使ってよい
② 使わない
③ 条件によって変わる → どんな条件のときに使いますか？`;

    // Dedup check against existing pending items
    const { data: existing } = await supabase
      .from("ai_feedback_items")
      .select("id")
      .eq("status", "pending")
      .ilike("question", `%${q.id}%`)
      .limit(1);
    if (existing && existing.length > 0) continue;

    const { error } = await supabase.from("ai_feedback_items").insert({
      category: categoryVal,
      question: questionText,
      speculation: `フェーズ: ${q.conversation_state ?? "不明"} / 重要度: ${q.importance}`,
      evidence: `category: ${q.category} / フェーズ: ${phase}\n予測場面: ${q.prediction || "なし"}`,
      status: "pending",
      confidence: q.importance >= 8 ? "high" : "medium",
    });
    if (!error) questionCount++;
  }

  const processed = items.length;
  const hasMore = processed === limit;
  return NextResponse.json({
    ok: true,
    offset,
    processed,
    confirmed: confirmedCount,
    questions_registered: questionCount,
    questions_candidates: questions.length,
    skipped: processed - confirmed.length - questions.length,
    // 続きがある場合: nextOffset を使って次の呼び出しを行う
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
  });
}

// POST: 週次 Vercel cron 用（GET と同じ処理に委譲。認証は GET 側で実施）
export async function POST(req: NextRequest) {
  return handleCronGET(req);
}

// 2026-12-23 統括役: vercel.json の cron なのに cron_run_logs に記録が無く、止まっても誰も気づけなかった（改善の流れの点検の20行目・KB ec8cb2ad）。
//   記録だけ・動きは変えない（止める CRON_LOG_WRAP=off）
export const GET = withCronLog("bulk-judge-knowledge", handleCronGET);
