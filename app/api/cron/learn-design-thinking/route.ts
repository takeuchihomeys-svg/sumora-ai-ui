import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import Anthropic from "@anthropic-ai/sdk";
import { withCronLog } from "@/app/lib/cron-log-wrap";
import { parseJsonArrayLoose } from "@/app/lib/json-array-salvage";

export const maxDuration = 120;

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "" });

async function handleGET(req: NextRequest) {
  // 2026-12-23 統括役: Vercel の cron は ?secret= を付けず「Authorization: Bearer <CRON_SECRET>」で呼ぶので、作った 08/22 から毎回 401 で
  //   一度も動いていなかった（cron_run_logs の 11/22〜12/23 の32回が全部 401・改善の流れの点検の20行目が見つけた）。ヘッダーでも通す。
  //   自動で書く行は段 P3（事例・ダイジェストに入れない）と札「自動学習」にし、竹内さんの決定より上に出ないようにする。止める LEARN_DESIGN_THINKING=off
  if ((process.env.LEARN_DESIGN_THINKING ?? "").trim().toLowerCase() === "off") return NextResponse.json({ skipped: "LEARN_DESIGN_THINKING=off" });
  const secret = req.nextUrl.searchParams.get("secret");
  const bearer = req.headers.get("authorization");
  const cronSecret = process.env.CRON_SECRET;
  const okBearer = !!cronSecret && bearer === `Bearer ${cronSecret}`;
  const okQuery = !!secret && (secret === process.env.CRON_SECRET || secret === process.env.INTERNAL_API_SECRET);
  if (!okBearer && !okQuery) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const now = new Date();
  const since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // 直近7日に追加・更新されたai_reply_knowledgeのconfirmedエントリ
  const { data: recentKnowledge } = await supabase
    .from("ai_reply_knowledge")
    .select("title, content, category, hypothesis_status, created_at, updated_at")
    .eq("hypothesis_status", "confirmed")
    .or(`created_at.gte.${since},updated_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .limit(20);

  // 直近7日に成約したケース
  const { data: recentWon } = await supabase
    .from("conversations")
    // 2026-10-02: conversations に conversation_state は無い（成約は status='closed_won'）。旧は毎回エラーで成約の例が空だった
    .select("status, updated_at")
    .eq("status", "closed_won")
    .gte("updated_at", since)
    .limit(10);

  // 既存のsystem_design_thinkingタイトル（重複防止）
  const { data: existingTitles } = await supabase
    .from("system_design_thinking")
    .select("title")
    .eq("is_current", true)
    .order("created_at", { ascending: false })
    .limit(30);

  if (!recentKnowledge?.length && !recentWon?.length) {
    return NextResponse.json({ skipped: true, reason: "直近7日の変化なし" });
  }

  const existingTitleList = (existingTitles ?? []).map(e => e.title).join("\n");
  const knowledgeSummary = (recentKnowledge ?? [])
    .map(k => `[${k.category}] ${k.title}: ${(k.content ?? "").slice(0, 200)}`)
    .join("\n");
  const wonSummary = (recentWon ?? [])
    // お客様の名前は LLM に渡さない（成約の日付だけ）
    .map(w => `成約 → closed_won (${w.updated_at?.slice(0, 10)})`)
    .join("\n");

  const prompt = `あなたはシステム設計思想を抽出するエージェントです。

【直近7日に追加・更新されたai_reply_knowledgeエントリ】
${knowledgeSummary || "なし"}

【直近7日の成約件数】
${wonSummary || "なし"}

【既に記録済みのsystem_design_thinkingタイトル（重複させない）】
${existingTitleList}

上記の変化から「なぜこのルールが追加されたか」「どんな設計判断が背景にあるか」を読み取り、
system_design_thinkingに記録すべき設計知見を抽出してください。

以下の形式でJSON配列を返してください（0件の場合は空配列）。
既存タイトルと内容が重複するものは含めないこと。
1回のcronで最大3件まで。

[
  {
    "title": "短いタイトル（30字以内）",
    "category": "architecture | prompt_engineering | data_model | ux | performance | ai_design",
    "insight": "知見の内容（何をどうしたか・200字以内）",
    "rationale": "なぜそうするか（根拠・100字以内）",
    "context": "どういう状況で生まれたか（日付含む・100字以内）",
    "applied_to": "適用したファイル・機能（50字以内）",
    "tags": ["タグ1", "タグ2"]
  }
]

抽出できる設計知見がなければ [] を返す。`;

  let insights: Array<{
    title: string;
    category: string;
    insight: string;
    rationale: string;
    context: string;
    applied_to: string;
    tags: string[];
  }> = [];

  // 2026-12-26 統括役（流れの点検の cron の赤・KB 9e0ef8e5）: 12/25・12/26 の 05:30 が 500（cron_run_logs の error_message は空）。
  //   Vercel の実行時の誤りは「JSON at position 1020 (line 18 column 45)」＝18行目は2件目の tags の行。日本語3件は 1024 の枠に入らず
  //   出力が切れ、`\[[\s\S]*\]` が最後の `]`（2件目の tags の閉じ）までを取って JSON.parse が投げ、読めた1件目も捨てて 500 だった。
  //   直し: ① 枠を 3000 に（3件×約700字）② 切れても完結した要素だけ拾う（json-array-salvage・rule-organize と weekly-learning と同じ型）
  //   ③ 切れたか・止まった理由を返す JSON に出し cron_run_logs に残す（次に止まった時に DB で読める）。止める LEARN_DESIGN_THINKING=off
  let parseNote: { stop: string | null; truncated: boolean; noArray: boolean; read: number } | null = null;
  try {
    const res = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 3000,
      messages: [{ role: "user", content: prompt }],
    });
    const text = res.content[0]?.type === "text" ? res.content[0].text.trim() : "[]";
    const loose = parseJsonArrayLoose<(typeof insights)[number]>(text);
    insights = loose.items.filter((x) => typeof x?.title === "string" && typeof x?.insight === "string");
    parseNote = { stop: res.stop_reason ?? null, truncated: loose.truncated, noArray: loose.noArray, read: insights.length };
    if (loose.truncated) console.warn(`[learn-design-thinking] 出力が途中で切れた（stop=${res.stop_reason}）→ 完結した ${insights.length}件だけ使う`);
  } catch (e) {
    console.error("[learn-design-thinking] LLM error", e);
    return NextResponse.json({ error: "LLM failed", detail: e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200) }, { status: 500 });
  }

  if (!insights.length) {
    // 切れて1件も読めない時だけ失敗（流れの点検が見つけられるように）。空の配列・配列なしは「新しい知見なし」
    if (parseNote?.truncated && !parseNote.noArray) return NextResponse.json({ error: "LLM output cut before one item", parse: parseNote }, { status: 500 });
    return NextResponse.json({ inserted: 0, reason: "新しい設計知見なし", parse: parseNote });
  }

  const inserted: string[] = [];
  for (const insight of insights.slice(0, 3)) {
    const { data, error } = await supabase
      .from("system_design_thinking")
      .insert({
        title: insight.title,
        category: insight.category,
        insight: insight.insight,
        rationale: insight.rationale,
        context: insight.context,
        applied_to: insight.applied_to,
        tags: [...new Set([...(Array.isArray(insight.tags) ? insight.tags : []), "自動学習"])].slice(0, 8),
        priority: 3,
      })
      .select("id, title")
      .single();
    if (!error && data) inserted.push(data.title);
  }

  console.log(`[learn-design-thinking] inserted ${inserted.length}件:`, inserted);
  return NextResponse.json({ inserted: inserted.length, titles: inserted, parse: parseNote });
}

// 2026-11-21 作業員N: cron_run_logs に記録を残す（記録だけ・動きは変えない・止める CRON_LOG_WRAP=off）
// 2026-12-26 統括役: 入れた数と読みの具合（切れたか・止まった理由）も result_json に（題は入れない）
export const GET = withCronLog("learn-design-thinking", handleGET, {
  summarize: (b) => {
    const o = (b ?? {}) as { inserted?: unknown; parse?: unknown; error?: unknown };
    return { inserted: typeof o.inserted === "number" ? o.inserted : null, parse: o.parse ?? null, error: typeof o.error === "string" ? o.error : null };
  },
});
