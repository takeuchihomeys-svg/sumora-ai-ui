import { NextRequest, NextResponse, after } from "next/server";
import { supabase } from "@/app/lib/supabase-server";
import { upsertKnowledge, buildKnowledgeEmbeddingInput, generateEmbedding } from "@/app/lib/knowledge-utils";
import { promoteToConfirmed } from "@/app/lib/knowledge-promote";
import { buildRuleConflictQuestion, SUMORA_QUESTION_SYSTEM_CONTEXT } from "@/app/lib/ai-feedback-guard";
import { startCronLog, finishCronLog } from "@/app/lib/cron-logger";
import { loadBlockedItems, markAttemptDone } from "@/app/lib/llm-job-attempts";
import { DRAFT_SKIP_STATUSES } from "@/app/lib/conversation-status";
import { EXCLUDE_FAILED_SENT_LIKE } from "@/app/lib/example-hygiene";
// 2026-09-18 保存する action_type が「取りに行く呼び出しのある値」かを門で確かめる（届かない行を新しく作らない）
import { normalizePromptRuleActionType } from "@/app/lib/prompt-rule-registry";
import Anthropic from "@anthropic-ai/sdk";
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
// 2026-09-27 竹内: テスト用の会話（YUMA）は学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
import { stageOnNow } from "@/app/lib/rollout";
import { inApplyWindow } from "@/app/lib/rag-garbage";
import { writerFromEdit, staffWriterSplitEnabled } from "@/app/lib/staff-writer";

export const maxDuration = 300;

// 2026-09-29 API 費用の調査: 差分学習の Sonnet（7日で118回・$1.0）が llm_usage_logs で名前なしだった → 名札だけ付ける
const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "", timeout: 30_000, maxRetries: 1, defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31", ...sumoraLlmMarks("learn_diffs") } });

// ── 失敗example バックオフ（2026-08-18追加）──
// 従来は分析失敗時に diff_analyzed_at を null にリセットしていたため、常に失敗する
// 「毒薬example」が毎日 失敗→リセット→翌日再失敗 のループに陥り、タイムガードの時間予算を
// 食い潰して他の未分析差分の処理を妨げていた（97de4baf / fcac5093 / 4cca435d が11日間ループ）。
// 失敗時は diff_analyzed_at を現在時刻+72時間にセットし、.is("diff_analyzed_at", null) の
// 取得クエリの対象から外して隔離する（新カラム追加なしの既存カラム流用）。
// ※ 再挑戦させたい場合は該当レコードの diff_analyzed_at を手動で null に戻す。
const FAILURE_BACKOFF_MS = 3 * 24 * 60 * 60 * 1000; // 72時間
async function backoffFailedExample(id: string, context: string): Promise<void> {
  const backoffDate = new Date(Date.now() + FAILURE_BACKOFF_MS).toISOString();
  console.warn(`[analyze-diffs] example ${id} 失敗（${context}）→ 3日後にバックオフ: ${backoffDate}`);
  await supabase.from("ai_reply_examples").update({ diff_analyzed_at: backoffDate }).eq("id", id);
}

// ── AI質問（ai_feedback_items）起票ガード ──
// 1日に大量起票されて竹内さんが処理しきれなくなるのを防ぐ:
// - pending 総数が MAX_PENDING_AI_QUESTIONS 件以上なら新規起票をスキップ
// - 1回の実行での新規起票は MAX_AI_QUESTIONS_PER_RUN 件まで
const MAX_PENDING_AI_QUESTIONS = 120;
const MAX_AI_QUESTIONS_PER_RUN = 10;
let aiQuestionsInsertedThisRun = 0;
let pendingAiQuestionCount: number | null = null;

// POST 冒頭で毎回呼ぶ（サーバレスのウォームスタートでモジュール変数が残るため）
function resetAiQuestionGuard() {
  aiQuestionsInsertedThisRun = 0;
  pendingAiQuestionCount = null;
}

// ai_feedback_items への INSERT 行の型。
// phase / importance は 2026-08 追加の専用カラム（従来は question / speculation テキスト内埋め込みのみだった）。
// 質問が関係するルールのフェーズ・重要度が取得できない起票経路では null を渡す（強制しない）。
type AiFeedbackItemInsert = {
  question: string;
  speculation?: string | null;
  category?: string | null;
  evidence?: string | null;
  confidence?: string | null;
  status?: string;
  entry_source?: string | null;
  aix_action?: string | null;
  phase?: string | null;      // 質問が関係するルールの会話フェーズ（例: 'proposing', 'hearing'）
  importance?: number | null; // ルールの重要度（数値、例: 9）
};

// ai_feedback_items への起票はすべてこの関数経由で行う（上限ガード付き）
async function insertAiQuestion(row: AiFeedbackItemInsert): Promise<boolean> {
  if (aiQuestionsInsertedThisRun >= MAX_AI_QUESTIONS_PER_RUN) {
    console.log(`[analyze-diffs] AI質問 1回あたり起票上限(${MAX_AI_QUESTIONS_PER_RUN}件)到達、新規起票スキップ`);
    return false;
  }
  if (pendingAiQuestionCount === null) {
    const { count } = await supabase
      .from("ai_feedback_items")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    pendingAiQuestionCount = count ?? 0;
  }
  if (pendingAiQuestionCount + aiQuestionsInsertedThisRun >= MAX_PENDING_AI_QUESTIONS) {
    console.log(`[analyze-diffs] AI質問pending上限(${MAX_PENDING_AI_QUESTIONS}件)到達、新規起票スキップ`);
    return false;
  }
  // 由来の構造化記録（単一真実源）: 呼び出し元が明示しない限り line_reply 由来として起票する。
  // メイン差分学習ループは entry_source='line_reply' フィルタ済みのためデフォルトが正しい。
  // AIX由来の起票（回帰センチネル等）は entry_source:'aix_action' + aix_action を row で明示的に渡すこと。
  const { error } = await supabase.from("ai_feedback_items").insert({ entry_source: "line_reply", ...row });
  if (error) {
    console.warn("[analyze-diffs] AI質問起票失敗:", error.message);
    return false;
  }
  aiQuestionsInsertedThisRun++;
  return true;
}

// コンポーネントが省略・大幅再構成された場合（structure変化）の学習ルール抽出
//「なぜこのパーツを省いたか」を学ぶ → カテゴリ=pattern
type BrainContext = {
  action?: string | null;
  reply_mode?: string | null;
  emotion?: string | null;
  urgency?: string | null;
  closing_strategy?: string | null;
  reply_direction?: string | null;
  checkpoint_stage?: string | null;
  last_aix_history?: string | null;
  next_steps?: string | null;
  customer_intent?: string | null;
  winning_pattern?: string | null;
};

function buildBrainContextText(brainContext: BrainContext): string {
  return [
    brainContext.action ? "action: " + brainContext.action : "",
    brainContext.reply_mode ? "reply_mode: " + brainContext.reply_mode : "",
    brainContext.emotion ? "emotion: " + brainContext.emotion : "",
    brainContext.urgency ? "urgency: " + brainContext.urgency : "",
    brainContext.closing_strategy ? "closing_strategy: " + brainContext.closing_strategy : "",
    brainContext.reply_direction ? "reply_direction: " + brainContext.reply_direction : "",
    brainContext.checkpoint_stage ? "checkpoint_stage: " + brainContext.checkpoint_stage : "",
    brainContext.last_aix_history ? "last_aix_history: " + brainContext.last_aix_history : "",
    brainContext.next_steps ? "next_steps: " + brainContext.next_steps : "",
    brainContext.customer_intent ? "customer_intent: " + brainContext.customer_intent : "",
    brainContext.winning_pattern ? "winning_pattern: " + brainContext.winning_pattern : "",
  ].filter(Boolean).join(", ");
}

// Brain・顧客コンテキストを conversations（suggested_aix_meta + property_customers.ai_summary_json）から
// 取得して BrainContext に整形する共通ヘルパー（fail-open: 失敗時は null）。
// メインループ（line_reply）と⑥AIX第2パスの両方で使用する。
async function fetchBrainContext(conversationId: string | null): Promise<BrainContext | null> {
  if (!conversationId) return null;
  try {
    const { data: brainConvData } = await supabase
      .from("conversations")
      .select("suggested_aix_meta, property_customers(ai_summary_json)")
      .eq("id", conversationId)
      .maybeSingle();
    if (!brainConvData) return null;
    const brainMeta = brainConvData.suggested_aix_meta as Record<string, unknown> | null;
    const brainCustomer = Array.isArray(brainConvData.property_customers)
      ? (brainConvData.property_customers[0] as Record<string, unknown> | null)
      : (brainConvData.property_customers as Record<string, unknown> | null);
    const brainSummary = brainCustomer?.ai_summary_json as Record<string, unknown> | null;
    return {
      action: (brainMeta?.action as string | null) ?? null,
      reply_mode: (brainMeta?.reply_mode as string | null) ?? null,
      emotion: (brainSummary?.emotion as string | null) ?? null,
      urgency: (brainSummary?.urgency as string | null) ?? null,
      closing_strategy: (brainMeta?.closing_strategy as string | null) ?? null,
      reply_direction: (brainMeta?.reply_direction as string | null) ?? null,
      checkpoint_stage: (brainMeta?.checkpoint_stage as string | null) ?? null,
      last_aix_history: (brainMeta?.last_aix_history as string | null) ?? null,
      next_steps: (brainMeta?.next_steps as string | null) ?? null,
      customer_intent: (brainMeta?.customer_intent as string | null) ?? null,
      winning_pattern: (brainSummary?.winning_pattern as string | null) ?? null,
    };
  } catch {
    return null; // fail-open: Brain取得失敗時はコンテキストなしで続行
  }
}

async function analyzeStructureDiff(
  customerMessage: string,
  aiComponentText: string,
  sentReply: string,
  componentState: string,
  componentName: string,
  brainContext?: BrainContext | null,
): Promise<{ skip: boolean; title?: string; rule?: string } | null> {
  try {
    const res = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 400,
      messages: [{
        role: "user",
        content: `物件送り文の「${componentName}」をスタッフが省略または大きく変更しました。なぜそうしたか学習ルールを抽出してください。

【AIが生成した「${componentName}」】
${aiComponentText}

【スタッフが実際に送った全文】
${sentReply}

【お客様のメッセージ・状況】
${customerMessage || "不明"}
${brainContext ? "\n【Brain・顧客コンテキスト】\n" + buildBrainContextText(brainContext) + "\nこのコンテキストを踏まえて省略判断を解釈してください。" : ""}

スキップ条件（以下なら {"skip":true} のみ返す）：
- 文が短すぎて判断できない
- 全文が固有情報（物件名・日付）のみ

学習ルールがある場合：
{"skip":false,"title":"${componentName}構成: [パターン名・30文字以内]","rule":"[どの状況でこのパーツを省く/変えるかの具体ルール・150文字以内]"}

▼ rule の文体指示（重要）：全シナリオ共通の禁止・必須ルールなら「必ず〜すること」「〜してはいけない」「〜は禁止」を使うこと。場面依存のパターンならそれ以外の表現を使うこと。

JSONのみ返す。`,
      }],
    });
    const text = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as { skip: boolean; title?: string; rule?: string };
  } catch {
    return null;
  }
}

// 物件ピックアップした: 特定のコンポーネント（intro/pickup/invite/closing）単位で差分分析
// aiComponentText = AIが生成したそのパーツのテキスト、sentReply = スタッフが送った全文
// Haikuがsentifyの中から該当パーツを特定して比較する
async function analyzeComponentDiff(
  customerMessage: string,
  aiComponentText: string,
  sentReply: string,
  componentState: string, // "property_send_pickup" 等
  componentName: string,  // "ピックアップ行（条件説明）" 等
  brainContext?: BrainContext | null,
): Promise<{ skip: boolean; title?: string; rule?: string } | null> {
  try {
    const res = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 500,
      messages: [{
        role: "user",
        content: `物件ピックアップメッセージの「${componentName}」パーツについて、スタッフがAI文案を改善した差分から学習ルールを抽出してください。

【AIが生成した「${componentName}」】
${aiComponentText}

【スタッフが実際に送った全文（この中から「${componentName}」に対応する部分を見つけて比較する）】
${sentReply}
${brainContext ? "\n【Brain・顧客コンテキスト】\n" + buildBrainContextText(brainContext) + "\nこのコンテキストを踏まえてスタッフの改善意図を解釈してください。" : ""}

分析手順：
① スタッフの全文の中からAIの「${componentName}」に対応する部分を特定する
② AIの生成と比較して変わった点（言い回し・強調・省略・言葉の選択）を特定する
③ その変化が次回の生成に活かせるルールかを判断する

スキップ条件（以下のみなら {"skip":true}）：
- 物件名・エリア・日時・顧客名などの固有情報だけが違う
- ほぼ同じ（90%以上一致）
- スタッフの文中に対応するパーツが見当たらない

学習ルールがある場合のJSON（スキップ以外）：
{"skip":false,"title":"${componentName}改善: [パターン名・30文字以内]","rule":"[次回から守るべきルール・200文字以内。NG表現→OK表現の対比で書く]"}

JSONのみを返す。説明不要。`,
      }],
    });
    const text = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as { skip: boolean; title?: string; rule?: string };
  } catch {
    return null;
  }
}

// ── analyzeDiff 用の静的システムプロンプト（prompt cache 対象）──
// 動的データ（顧客メッセージ・下書き・送信文・フェーズ・brainContext）は user メッセージに分離する
const ANALYZE_DIFF_SYSTEM = `スタッフが実際に送った返信とAIの下書きを「構成・文の役割」レベルで比較分析し、改善パターンを抽出してください。

▼ この順番で分析する
① スタッフの返信を1文ずつ分解し、各文の「役割」をラベル付け
   役割ラベル例：[承認][共感][情報提供][提案][申込誘導][確認質問][次アクション][感謝][サポート姿勢]
② AIの下書きも同様に分解・役割付け
③ 役割レベルで比較：削除された役割・追加された役割・順番の変化を特定
④ 「なぜその構成がこのお客様の心理に正解か」を1文で考える

▼ スキップ条件（以下のみなら {"skip":true} のみ返す）
- 固有情報（物件名・金額・日時・住所・顧客名）のみ違う
- 誤字修正のみ（1〜2文字）
- 役割・構成・意図に実質的な差がない（ほぼ同じ）

▼ 学習ルールがある場合のJSON出力
{"skip":false,"title":"差分学習: [構成パターン名（30文字以内・具体的に）]","rule":"[役割レベルのルール。NG構成→OK構成、なぜその順番が正解かの理由を含む。250文字以内]","category":"[pattern=構成テンプレート / style=文体・トーン / phrase=言い回し のいずれかのみ。principle は絶対に選ばないこと]","trigger_example":"[このルールが適用される典型的なお客様メッセージの例文（1〜2文）。お客様が実際に送ってきそうな言葉で書く。ルールの説明文ではなくお客様側のメッセージそのものを書くこと]"}

▼ rule の文体指示（重要）
全シナリオに共通して適用すべきポリシー・禁止ルールの場合は必ず「必ず〜すること」「〜してはいけない」「〜は禁止」の表現を使ってください。
特定の場面・状況に依存するパターンの場合はそれ以外の表現（「〜が効果的」「〜を優先する」など）を使ってください。

JSONのみを返す。分析の途中経過は不要。`;

// AIドラフトと実送信の差分を比較して学習ルールを抽出
async function analyzeDiff(
  customerMessage: string,
  aiDraft: string,
  sentReply: string,
  conversationState: string,
  componentHint = "",
  brainContext?: BrainContext | null,
): Promise<{ skip: boolean; title?: string; rule?: string; category?: string; trigger_example?: string } | null> {
  try {
    const res = await client.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 900,
      // Sonnet 5 は thinking 省略時に adaptive がデフォルトON → max_tokens 900 を食い潰すため明示的に無効化
      thinking: { type: "disabled" },
      // prompt cache: 静的な分析指示（ANALYZE_DIFF_SYSTEM）をキャッシュし、動的データは user に分離
      system: [
        { type: "text", text: ANALYZE_DIFF_SYSTEM, cache_control: { type: "ephemeral", ttl: "1h" } },
      ],
      messages: [{
        role: "user",
        content: `${componentHint ? componentHint + "\n\n" : ""}【お客様のメッセージ】
${customerMessage || "不明"}

【AIの下書き】
${aiDraft}

【スタッフが実際に送った返信（正解）】
${sentReply}

【フェーズ】${conversationState}
${brainContext ? "\n【Brain・顧客コンテキスト】\n" + buildBrainContextText(brainContext) + "\nこのコンテキストを踏まえてルールの汎用性を判断してください（顧客固有の特殊ケースは除外する）。" : ""}`,
      }],
    });

    const text = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "";
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return JSON.parse(jsonMatch[0]) as { skip: boolean; title?: string; rule?: string; category?: string; trigger_example?: string };
  } catch {
    return null;
  }
}

function textSimilarity(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, "");
  const s2 = b.replace(/\s+/g, "");
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  // 文字レベルLCS（Dice係数）— 旧実装は j がループをまたいでリセットされず不正確だった
  const la = [...s1], lb = [...s2];
  const m = la.length, n = lb.length;
  // メモリ節約のため1次元DP
  const dp = new Array(n + 1).fill(0);
  let prev = 0;
  for (let i = 1; i <= m; i++) {
    prev = 0;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = la[i - 1] === lb[j - 1] ? prev + 1 : Math.max(dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  const lcs = dp[n];
  return (2 * lcs) / (m + n); // Dice係数
}

// 修正量に応じて importance を変動
// sim < 0.4 = 大幅修正 → 9 / 0.4〜0.65 = 中程度 → 8 / 0.65〜 = 微修正 → 6
// ②-2 昇格経路復旧（2026-08）: 微修正の初期値を 7→6 に引き下げ。
// 未検証の hypothesis を confirmed（importance7）と同列で配信しないため。
// confirmed 昇格時に promoteToConfirmed 側で importance>=7 に引き上げる。
function diffImportance(sim: number): number {
  if (sim < 0.4) return 9;
  if (sim < 0.65) return 8;
  return 6;
}

// ── スマートナレッジフロー: ヘルパー関数 ──

// アクションキーワードを含むタイトルかどうかを判定（Tier 1 サイレント昇格に使用）
const ACTION_KEYWORDS = ["内覧", "申込", "物件", "確認", "お客様", "送信", "ピックアップ", "見積", "書類", "挨拶", "クロージング", "誘導", "改善"];
function isContentClear(title: string): boolean {
  return ACTION_KEYWORDS.some(kw => title.includes(kw));
}

// GAP-7: policy型コンテンツ検出（普遍的な禁止・必須制約を示すキーワード）
// Tier 1 サイレント昇格時にai_reply_knowledgeへのconfirm昇格の代わりにai_prompt_rulesへ保存するために使用
const POLICY_KEYWORDS = /禁止|絶対|必ず|してはいけない|しないこと|してはならない|使用禁止|送ってはいけない|言ってはいけない|を徹底|に徹する|することが重要|が重要です|を心がける|を心がけ|すべきです|べきです|が望ましい|を避ける|を避け|NG表現|推奨しない/;
function isPolicyContent(content: string): boolean {
  return POLICY_KEYWORDS.test(content);
}

// 曖昧ナレッジ判定（タイトルが短すぎる、または内容に条件・場面の記述がない）
const STRUCTURE_MARKERS = ["→", "する場合", "ときは", "場面", "タイミング", "場合は", "際は", "のは", "すると"];
function isAmbiguous(title: string, content: string): boolean {
  if (title.replace(/\s+/g, "").length < 15) return true;
  if (!STRUCTURE_MARKERS.some(m => content.includes(m))) return true;
  return false;
}

// NGフレーズを抽出（「〜はNG」「〜禁止」などのパターン）
function extractNgPhrases(content: string): string[] {
  const results: string[] = [];
  // パターン1: 「〜」はNG / 「〜」は禁止 / 「〜」は使わない
  const pat1 = /「([^」]{4,40})」(?:はNG|を使わない|は禁止|してはいけない|は不可)/g;
  let m: RegExpExecArray | null;
  while ((m = pat1.exec(content)) !== null) results.push(m[1]);
  // パターン2: 〜はNG / 〜禁止（単純表現）
  const pat2 = /([^\s。、\n「」]{5,30})(?:はNG|禁止)/g;
  while ((m = pat2.exec(content)) !== null) results.push(m[1]);
  return results;
}

// ── AUTO-JUDGE: 新規INSERTナレッジをSonnetで即時品質判定 ──
// importance >= 7 のものを対象に、同一ステートの confirmed ルールと比較して
// confirm / question / contradiction / skip を返す。
// 失敗・タイムアウト時は "skip" を返してメインループを止めない。
const MAX_JUDGE_PER_RUN = 8; // 1クロン実行あたりの最大判定回数（LLM呼び出しコスト・タイムガード対策）

async function autoJudgeKnowledge(
  knowledgeId: string,
  title: string,
  content: string,
  conversationState: string | null,
  importance: number,
  triggerExample?: string,
  conversationId?: string | null,
): Promise<{ verdict: "confirm" | "question" | "contradiction" | "skip"; reason: string; existingRulesText?: string }> {
  if (importance < 7) return { verdict: "skip", reason: "" };

  const { data: existing } = await supabase
    .from("ai_reply_knowledge")
    .select("title, content")
    .eq("hypothesis_status", "confirmed")
    .eq("conversation_state", conversationState ?? "")
    .order("importance", { ascending: false })
    .limit(3);

  const existingText = (existing ?? []).map((r, i) =>
    `${i + 1}. ${(r.title as string)}: ${String(r.content).slice(0, 100)}`
  ).join("\n") || "（なし）";
  // 矛盾質問テキスト用: 統一フォーマット（■ ぶつかっている既存ルール）に合わせて【ルールN】形式で保持
  const existingRulesText = (existing ?? []).map((r, i) =>
    `【ルール${i + 1}】「${(r.title as string)}」\n${String(r.content).slice(0, 250)}`
  ).join("\n\n") || "（なし）";

  // 顧客コンテキスト取得: fail-open（取得失敗時は contextNote="" で通常通り動作）
  let contextNote = "";
  if (conversationId) {
    try {
      const { data: convData } = await supabase
        .from("conversations")
        .select("suggested_aix_meta, property_customers(ai_summary_json)")
        .eq("id", conversationId)
        .maybeSingle();
      if (convData) {
        const meta = convData.suggested_aix_meta as Record<string, unknown> | null;
        const customer = Array.isArray(convData.property_customers)
          ? (convData.property_customers[0] as Record<string, unknown> | null)
          : (convData.property_customers as Record<string, unknown> | null);
        const summary = customer?.ai_summary_json as Record<string, unknown> | null;
        const brainLines: string[] = [];
        if (meta?.reply_mode) brainLines.push(`reply_mode: ${meta.reply_mode as string}`);
        if (meta?.enforcement_level) brainLines.push(`enforcement_level: ${meta.enforcement_level as string}`);
        if (meta?.closing_strategy) brainLines.push(`closing_strategy: ${meta.closing_strategy as string}`);
        const analysisLines: string[] = [];
        if (summary?.emotion) analysisLines.push(`emotion: ${summary.emotion as string}`);
        if (summary?.urgency) analysisLines.push(`urgency: ${summary.urgency as string}`);
        if (summary?.style) analysisLines.push(`style: ${summary.style as string}`);
        if (summary?.winning_pattern) analysisLines.push(`winning_pattern: ${summary.winning_pattern as string}`);
        if (brainLines.length > 0 || analysisLines.length > 0) {
          const parts: string[] = [];
          if (brainLines.length > 0) parts.push(`Brain判定: ${brainLines.join(", ")}`);
          if (analysisLines.length > 0) parts.push(`顧客分析: ${analysisLines.join(", ")}`);
          contextNote = `\n顧客コンテキスト（このコンテキストを考慮してルールの有効性を判定してください）:\n${parts.join("\n")}`;
        }
      }
    } catch {
      // 取得失敗は無視してcontextNote=""のまま継続
    }
  }

  const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s/g, "");
  if (!apiKey) return { verdict: "skip", reason: "" };

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(8_000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        ...sumoraLlmMarks("learn_diffs_judge"),
      },
      body: JSON.stringify({
        model: "claude-sonnet-5",
        max_tokens: 300,
        thinking: { type: "disabled" },
        // prompt cache: 静的な審査指示 + SUMORA_QUESTION_SYSTEM_CONTEXT をキャッシュ。
        // 動的データ（contextNote・ナレッジ内容・既存ルール）は user メッセージに分離。
        system: [
          {
            type: "text",
            text: `あなたは賃貸仲介営業AIの品質審査員です。ユーザーメッセージのナレッジを判定してください。
この判定結果（question/contradiction）は竹内さんへのAI質問の起票に使われるため、以下のシステム絶対ルールを必ず参照してください。
スモラ確定ルールと同じ内容・矛盾する内容の確認質問は不要です（その場合は confirm または skip 相当の判定にする）。
AIXボタン由来の文と通常返信の領域を混同した判定・質問理由を書いてはいけません。

${SUMORA_QUESTION_SYSTEM_CONTEXT}`,
            cache_control: { type: "ephemeral", ttl: "1h" },
          },
        ],
        messages: [{
          role: "user",
          content: `${contextNote}
タイトル: ${title}
内容: ${content.slice(0, 200)}
フェーズ: ${conversationState ?? "不明"}
重要度: ${importance}
トリガー例文: ${triggerExample?.slice(0, 100) ?? "不明"}
既存確定ルール（同じ状況）:
${existingText}
JSONのみで回答: {"verdict":"confirm"|"question"|"contradiction","reason":"何が問題か・竹内さんに何を確認すればよいかを60字以内で具体的に"}`,
        }],
      }),
    });
    if (!res.ok) return { verdict: "skip", reason: "" };
    const data = await res.json() as { content?: Array<{ type: string; text?: string }> };
    const text = data.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "";
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { verdict: "skip", reason: "" };
    const parsed = JSON.parse(match[0]) as { verdict?: string; reason?: string };
    if (
      parsed.verdict === "confirm" ||
      parsed.verdict === "question" ||
      parsed.verdict === "contradiction"
    ) {
      return { verdict: parsed.verdict, reason: parsed.reason ?? "", existingRulesText };
    }
    return { verdict: "skip", reason: "" };
  } catch {
    return { verdict: "skip", reason: "" };
  }
}

// 矛盾検知: 新ナレッジのNGフレーズが、同じ conversation_state の confirmed ルールや HUMAN-* ルールに
// 含まれていれば ai_feedback_items（AI質問タブ）に起票する。
// newKnowledgeId: 矛盾の起因となった新規 hypothesis ナレッジの id（ai-feedback 回答時の closed-loop に使用）
async function checkContradiction(
  title: string,
  content: string,
  conversationState: string | null,
  newKnowledgeId?: string,
  aiDraft?: string,
  sentReply?: string,
): Promise<void> {
  try {
    const ngPhrases = extractNgPhrases(content);
    if (ngPhrases.length === 0) return;

    let query = supabase
      .from("ai_reply_knowledge")
      .select("id, title, content")
      .eq("hypothesis_status", "confirmed")
      .limit(50);
    if (conversationState) query = query.eq("conversation_state", conversationState);
    const { data: confirmedRules } = await query;
    if (!confirmedRules || confirmedRules.length === 0) return;

    // 新ナレッジの統計（重要度・適用/正解/誤答）を質問文の統一フォーマットに載せるため取得
    let newImportance: number | null = null;
    let newApply = 0, newCorrect = 0, newWrong = 0;
    if (newKnowledgeId) {
      const { data: kRow } = await supabase
        .from("ai_reply_knowledge")
        .select("importance, apply_count, correct_count, wrong_count")
        .eq("id", newKnowledgeId)
        .maybeSingle();
      if (kRow) {
        newImportance = (kRow.importance as number | null) ?? null;
        newApply = (kRow.apply_count as number | null) ?? 0;
        newCorrect = (kRow.correct_count as number | null) ?? 0;
        newWrong = (kRow.wrong_count as number | null) ?? 0;
      }
    }

    for (const ngPhrase of ngPhrases) {
      const phraseNorm = ngPhrase.replace(/\s+/g, "");
      for (const rule of confirmedRules) {
        const ruleContent = ((rule.content as string) ?? "").replace(/\s+/g, "");
        if (!ruleContent.includes(phraseNorm)) continue;

        // 矛盾検知: ai_feedback_items で重複起票防止。
        // 質問文フォーマット変更に強い [knowledge_id:] [old_knowledge_id:] マーカー照合（AUTO-JUDGE経路と同方式）。
        // newKnowledgeId が無い場合のみ、実際の質問文に含まれる「{title}」で照合
        const dedupKey = newKnowledgeId
          ? `[knowledge_id:${newKnowledgeId}] [old_knowledge_id:${rule.id as string}]`
          : `「${title.slice(0, 20)}`;
        const { data: existing } = await supabase
          .from("ai_feedback_items")
          .select("id")
          .in("status", ["pending", "answered", "applied"])
          .ilike("question", `%${dedupKey.replace(/[%_\\]/g, "\\$&")}%`)
          .limit(1);
        if (existing && existing.length > 0) continue;

        const knowledgePrefix = newKnowledgeId ? `[knowledge_id:${newKnowledgeId}] [old_knowledge_id:${rule.id as string}]` : "";
        await insertAiQuestion({
          question: buildRuleConflictQuestion({
            markerPrefix: knowledgePrefix,
            newRule: {
              title: title.slice(0, 50),
              content: content.slice(0, 400),
              phase: conversationState,
              importance: newImportance,
              applyCount: newApply,
              correctCount: newCorrect,
              wrongCount: newWrong,
            },
            existingRulesText: `【ルール1】「${(rule.title as string).slice(0, 50)}」\n${String((rule.content as string) ?? '').slice(0, 300) || '（内容なし）'}`,
            conflictReason: `新しく学んだルールに含まれるNGフレーズ「${ngPhrase}」が、既存の確定ルール本文に含まれています。新ルールを採用すると既存ルールと逆の対応になる可能性があります。`,
          }),
          speculation: `新ナレッジ内のNGフレーズ「${ngPhrase}」が、既存 confirmed ルール「${(rule.title as string).slice(0, 50)}」の本文に含まれていました。新ナレッジは hypothesis のまま保留しています。`,
          category: "knowledge_gap",
          evidence: `既存ナレッジID: ${rule.id as string}${newKnowledgeId ? ` / 新ナレッジID: ${newKnowledgeId}` : ""} / 新ナレッジ内容（抜粋）: ${content.slice(0, 120)} / AIが送った文（抜粋）: ${(aiDraft ?? '').slice(0, 200) || '（記録なし）'} / スタッフが修正した文（抜粋）: ${(sentReply ?? '').slice(0, 200) || '（修正なし）'}`,
          confidence: "high",
          status: "pending",
          phase: conversationState,
          importance: newImportance,
        });
      }
    }

    // ── HUMAN-* ルール（竹内さん確認済みの最高優先ルール）との矛盾検知 ──
    // 新ナレッジが HUMAN-* ルールの内容と矛盾する可能性がある場合、
    // どちらが正しいか竹内さんに確認するため ai_feedback_items（AI質問タブ）に起票する
    const { data: humanRules } = await supabase
      .from("ai_prompt_rules")
      .select("rule_key, rule_text")
      .like("rule_key", "HUMAN-%")
      .eq("is_active", true)
      .limit(50);

    if (humanRules && humanRules.length > 0) {
      for (const ngPhrase of ngPhrases) {
        const phraseNorm = ngPhrase.replace(/\s+/g, "");
        for (const humanRule of humanRules) {
          const ruleText = ((humanRule.rule_text as string) ?? "").replace(/\s+/g, "");
          if (!ruleText.includes(phraseNorm)) continue;

          // dedup: [knowledge_id:] マーカー（無ければ「{title}」）× HUMANルールkey の組み合わせで照合。
          // [knowledge_id:] 単独だと同一ナレッジのAUTO-JUDGE品質チェック質問と衝突して過剰スキップするため、
          // 質問文に実際に含まれる「{rule_key}（竹内さん確認済み」もAND条件にして矛盾ペア単位で判定する
          const dedupKeyHuman = newKnowledgeId
            ? `[knowledge_id:${newKnowledgeId}]`
            : `「${title.slice(0, 20)}`;
          const humanRuleKeyFragment = `「${humanRule.rule_key as string}（竹内さん確認済み`;
          const { data: existingHuman } = await supabase
            .from("ai_feedback_items")
            .select("id")
            .in("status", ["pending", "answered", "applied"])
            .ilike("question", `%${dedupKeyHuman.replace(/[%_\\]/g, "\\$&")}%`)
            .ilike("question", `%${humanRuleKeyFragment.replace(/[%_\\]/g, "\\$&")}%`)
            .limit(1);
          if (existingHuman && existingHuman.length > 0) continue;

          const knowledgePrefixHuman = newKnowledgeId ? `[knowledge_id:${newKnowledgeId}]` : "";
          await insertAiQuestion({
            question: buildRuleConflictQuestion({
              markerPrefix: knowledgePrefixHuman,
              newRule: {
                title: title.slice(0, 50),
                content: content.slice(0, 400),
                phase: conversationState,
                importance: newImportance,
                applyCount: newApply,
                correctCount: newCorrect,
                wrongCount: newWrong,
              },
              existingRulesText: `【ルール1】「${humanRule.rule_key as string}（竹内さん確認済み・HUMAN最優先ルール）」\n${String((humanRule.rule_text as string) ?? '').slice(0, 300) || '（内容なし）'}`,
              conflictReason: `新しく学んだルールに含まれるNGフレーズ「${ngPhrase}」が、竹内さん確認済みのHUMAN最優先ルール本文に含まれています。新ルールを採用するには最優先ルールの修正が必要です。`,
            }),
            speculation: `新ナレッジのNGフレーズ「${ngPhrase}」が HUMAN優先ルール（${humanRule.rule_key as string}）の本文に含まれていました。新ナレッジを採用するには最優先ルールの修正が必要です。`,
            category: "knowledge_gap",
            evidence: `HUMANルールkey: ${humanRule.rule_key as string}${newKnowledgeId ? ` / 新ナレッジID: ${newKnowledgeId}` : ""} / HUMANルール本文（抜粋）: ${(humanRule.rule_text as string).slice(0, 80)} / 新ナレッジ内容（抜粋）: ${content.slice(0, 80)}`,
            confidence: "high",
            status: "pending",
            phase: conversationState,
            importance: newImportance,
          });
        }
      }
    }
  } catch { /* 矛盾検知失敗はメイン処理を止めない */ }
}

// ── ブーストインフレ防止ガード ──
// 「よく引かれる（apply_count高い）」だけで正解率を見ずに importance を +1 する盲目ブーストを防ぐ。
// - apply_count > 0 かつ correct_count/apply_count < 0.5 → ブースト不可（正解率が不十分）
// - correct+wrong > 0 かつ wrong/(correct+wrong) >= 0.4 → ブースト不可（外れ率が高い）
// - フィードバック未取得（apply_count=0 かつ correct+wrong=0）は通す（新規ルールの成長を止めない）
type BoostStats = { apply_count?: number | null; correct_count?: number | null; wrong_count?: number | null };
function isBoostEligible(rule: BoostStats): boolean {
  const applyCount = rule.apply_count ?? 0;
  const correct = rule.correct_count ?? 0;
  const wrong = rule.wrong_count ?? 0;
  if (applyCount > 0 && correct / applyCount < 0.5) return false;
  if (correct + wrong > 0 && wrong / (correct + wrong) >= 0.4) return false;
  return true;
}

// ── モジュールレベル定数（コンポーネント学習・ポジティブ強化で共用）──
const STATE_LEARNABLE: Record<string, string[]> = {
  property_send:                    ["intro", "pickup", "invite", "calendar", "closing"],
  property_send_new_arrival:        ["intro", "pickup", "invite", "calendar", "closing"],
  property_send_widen:              ["intro", "widen_note", "pickup", "invite", "closing"],
  viewing_invite:                   ["greeting", "situation", "invite", "closing"],
  application_push:                 ["movein_date", "appeal", "cta", "invite", "reassurance", "closing"],
  application_push_push:            ["greeting", "appeal", "cta", "reassurance", "closing"],
  application_push_confirm:         ["greeting", "confirmation", "closing"],
  application_push_docs_request:    ["greeting", "doc_list", "cta", "closing"],
  acknowledge_check:                ["greeting", "property_info", "estimate_request", "closing"],
  // 全アクション網羅（ポジティブ強化・差分学習の抜け防止）
  property_recommendation:          ["intro", "recommendation", "appeal", "invite", "closing"],
  property_check_result:            ["intro", "result", "calendar", "invite", "closing"],
  property_check_result_available:  ["intro", "result", "calendar", "invite", "closing"],
  property_check_result_unavailable:["intro", "result", "closing"],
  property_check_result_alternative:["intro", "result", "invite", "closing"],
  condition_hearing:                ["greeting", "intro", "cta", "closing"],
  meeting_place:                    ["greeting", "confirmation", "location", "closing"],
  estimate_sheet:                   ["greeting", "estimate_note", "invite", "closing"],
  followup_revive:                  ["greeting", "reminder", "invite", "cta", "closing"],
  // F05: followup_revive の states に含まれるが STATE_LEARNABLE に未定義だったエントリ
  hearing:                          ["greeting", "questions", "proposal", "closing"],
  proposing:                        ["greeting", "recommendation", "appeal", "invite", "closing"],
  // MED-10: ACTION_TO_STATE にあるが STATE_LEARNABLE に抜けていたエントリ
  greeting_viewing:                 ["greeting", "reminder", "closing"],
  property_check_result_vacate_date:       ["greeting", "result", "calendar", "invite", "closing"],
  property_check_result_mgmt_guarantor:    ["greeting", "result", "invite", "closing"],
  property_check_result_mgmt_move_in:      ["greeting", "result", "closing"],
  property_check_result_mgmt_initial_cost: ["greeting", "result", "invite", "closing"],
  property_check_result_mgmt_parking:      ["greeting", "result", "closing"],
  property_check_result_mgmt_pet:          ["greeting", "result", "closing"],
};

const COMPONENT_NAMES: Record<string, string> = {
  intro:            "挨拶文",
  pickup:           "ピックアップ行（条件説明）",
  invite:           "内覧誘導文",
  calendar:         "内覧可能日時の記載（直近ですと〜ご案内可能です）",
  closing:          "締め文",
  greeting:         "挨拶文",
  situation:        "状況・背景説明",
  appeal:           "物件アピール文",
  cta:              "申込み後押し文",
  reassurance:      "不安解消・フォロー一言（保証会社審査〜キャンセル料なし等）",
  movein_date:      "入居日安心（〇月〇日のご入居で問題ございません！！）",
  property_info:    "物件・確認内容の記載",
  estimate_request: "最大限割引した初期費用の御見積もり依頼",
  recommendation:   "おすすめ物件の紹介文",
  result:           "物件確認結果（空室あり/満室等）",
  confirmation:     "日程・内容の確認文",
  location:         "待ち合わせ場所の案内",
  reminder:         "久しぶり連絡・状況確認文",
  estimate_note:    "見積書の補足説明文",
  doc_list:         "必要書類リスト",
  widen_note:       "条件広げ説明文",
};

// reply_angle を日本語ラベルに変換（AI質問フォーマット「▶ 変化した部分」用）
function getReplyAngleLabel(angle: string | null): string {
  if (!angle) return "全体的な修正";
  if (angle.startsWith("component_diff:")) {
    const parts = angle.replace("component_diff:", "").split(",").map(c => {
      const m = c.match(/^(\w+)\((\w+)\)$/);
      const compKey = m ? m[1] : c;
      const changeType = m ? m[2] : "phrase";
      const compName = COMPONENT_NAMES[compKey] ?? compKey;
      const typeName = changeType === "structure" ? "構成変更" : "言い回し変更";
      return `${compName}（${typeName}）`;
    });
    return parts.join("、");
  }
  return angle;
}

// 【textSimilarity 案C】数字・肯否変化がある場合のみ true（意味的変化の有無を低コストで判定）
// 言い回しが変わっても数字・Yes/Noが同じなら意味的に同じとみなす
function hasSemanticChange(a: string, b: string): boolean {
  const numsA = a.match(/\d+/g) ?? [];
  const numsB = b.match(/\d+/g) ?? [];
  if (JSON.stringify(numsA) !== JSON.stringify(numsB)) return true;
  const negA = (a.match(/(?:できません|ございません|ありません|いません|しません|ません)/g) ?? []).length;
  const negB = (b.match(/(?:できません|ございません|ありません|いません|しません|ません)/g) ?? []).length;
  return negA !== negB;
}

// 【textSimilarity 案B】グレーゾーン（sim 0.7〜0.95）のみ Haiku で意味的同一性を判定
// 「大倉さんご都合如何」vs「はいかが」など言い回し差分の誤学習を防止
async function isMeaningfullySame(aiText: string, sentText: string): Promise<boolean> {
  try {
    const res = await client.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 50,
      messages: [{ role: "user", content:
        `以下2つの文章は意味・意図が実質的に同じですか？言い回しが違うだけかどうか判断してください。\n【A】${aiText.slice(0, 400)}\n【B】${sentText.slice(0, 400)}\nJSONのみ: {"same": true}または{"same": false}`,
      }],
    });
    const text = res.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() ?? "";
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return false;
    const parsed = JSON.parse(match[0]) as { same: boolean };
    return parsed.same === true;
  } catch {
    return false;
  }
}

// ── 回帰センチネル: 反復削除フレーズの自動検知・ナレッジ降格 ──
// 特定顧客の特殊ケース返信が文脈を剥がされて汎用フレーズ化 → 別顧客に誤出力される事故
// （例:「入居の審査まで」が内覧希望客に誤出力）を毎日自動検知する。
// 直近14日の was_ai_modified 例から「AI案にあってスタッフが削除した文」を文単位で抽出し、
// 別の conversation_id で2件以上削除されたフレーズを「反復削除フレーズ」と判定。
// 該当する ai_reply_knowledge を importance=min(現値,3) に降格（削除・rejected化はしない）し、
// ai_feedback_items（TemplateModal「❓ AI質問」タブ）に竹内さんへの確認質問を起票する。

// AIXアクション → 表示ラベル（AI質問タイトル・本文に埋め込む。TemplateModal の AIX_ACTION_LABELS と整合）
const AIX_ACTION_QUESTION_LABELS: Record<string, string> = {
  property_send: "物件ピックアップ",
  property_recommendation: "物件オススメ",
  property_check_result: "物件確認した",
  estimate_sheet: "見積書",
  viewing_invite: "内覧へ！",
  application_push: "申込へ！",
  meeting_place: "待ち合わせ",
  condition_hearing: "条件ヒアリング",
  greeting_viewing: "内覧後の挨拶",
  acknowledge_check: "確認します",
  followup_revive: "追客する",
  cost_explain: "初期費用を説明",
  cost_breakdown: "初期費用について",
  phone_call: "電話をかける",
  phone_followup: "電話終了後",
  guarantor_info: "保証会社について",
};
// サブキー付き（property_check_result_available / application_push_push 等）でも前方一致でラベルを引く
function aixActionLabel(action: string): string {
  if (AIX_ACTION_QUESTION_LABELS[action]) return AIX_ACTION_QUESTION_LABELS[action];
  const base = Object.keys(AIX_ACTION_QUESTION_LABELS)
    .sort((a, b) => b.length - a.length)
    .find((k) => action.startsWith(k));
  return base ? AIX_ACTION_QUESTION_LABELS[base] : action;
}

// 句点・！！・改行で文分割（20文字以上のみ対象 = 固有情報の短文を除外）
function splitSentences(text: string): string[] {
  return text
    .split(/[。\n！!？?]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20);
}

// ── 成約済み・終了済み会話のexampleを除外するpost-filter（2026-08-20追加）──
// ai_reply_examples には conversation_status カラムがないため、conversation_id で
// conversations テーブルをフェッチしてステータスを確認する。
// 除外対象: DRAFT_SKIP_STATUSES（conversation-status.ts に集約）のステータス、
// または is_post_apply=true の会話
async function excludeClosedConversationIds(
  items: Array<{ conversation_id?: string | null }>
): Promise<Set<string>> {
  const convIds = [...new Set(
    items.map((i) => i.conversation_id as string | null).filter((id): id is string => !!id)
  )];
  if (convIds.length === 0) return new Set();
  const { data: convRows } = await supabase
    .from("conversations")
    .select("id, status, is_post_apply")
    .in("id", convIds);
  if (!convRows || convRows.length === 0) return new Set();
  return new Set(
    convRows
      .filter((c) => DRAFT_SKIP_STATUSES.has(c.status as string) || !!(c.is_post_apply as boolean))
      .map((c) => c.id as string)
  );
}

async function detectRepeatedDeletions(): Promise<{ detected: number; demoted: number }> {
  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const { data: recentExamples, error } = await supabase
    .from("ai_reply_examples")
    .select("id, conversation_id, ai_draft, sent_reply, entry_source, aix_action, conversation_state")
    .eq("was_ai_modified", true)
    .not("ai_draft", "is", null)
    .not("sent_reply", "is", null)
    // 2026-09-11 データ衛生: 生成失敗文の下書き・送信文を「削除パターン」の材料にしない（両列 NOT NULL 前提）
    .not("ai_draft", "like", EXCLUDE_FAILED_SENT_LIKE)
    .not("sent_reply", "like", EXCLUDE_FAILED_SENT_LIKE)
    .gte("created_at", fourteenDaysAgo)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !recentExamples || recentExamples.length === 0) return { detected: 0, demoted: 0 };
  // 2026-11-28 作業員L（統括役の決め3-2・申込以降を学びに使わない）: 消された言い回しの数えは entry_source で絞っておらず、検索の外（rag_excluded）の手本も数えていた。
  //   DIFF_DELETION_SKIP_RAG_EXCLUDED=on（既定 off・段階で読む）の時だけ rag_excluded の行を外す
  if (await stageOnNow("DIFF_DELETION_SKIP_RAG_EXCLUDED", null)) {
    const kept = recentExamples.filter((r) => (r as { entry_source?: string | null }).entry_source !== "rag_excluded");
    if (kept.length !== recentExamples.length) console.info(JSON.stringify({ tag: "analyze-diffs:deletion-skip-rag-excluded", n: recentExamples.length - kept.length }));
    recentExamples.splice(0, recentExamples.length, ...kept);
    if (!recentExamples.length) return { detected: 0, demoted: 0 };
  }

  // 成約済み・終了済み会話（DRAFT_SKIP_STATUSES・is_post_apply=true）を除外
  const _closedIdsRepeat = await excludeClosedConversationIds(
    recentExamples as Array<{ conversation_id?: string | null }>
  );
  const filteredRecent = _closedIdsRepeat.size > 0
    ? recentExamples.filter((ex) => {
        const cid = (ex as { conversation_id?: string | null }).conversation_id ?? null;
        return !cid || !_closedIdsRepeat.has(cid);
      })
    : recentExamples;
  if (filteredRecent.length === 0) return { detected: 0, demoted: 0 };

  // ① 各例で「ai_draftにあってsent_replyから消えた文」を抽出し、類似フレーズをクラスタ化
  // aixActions: このフレーズを含んでいたAIX由来例のアクション種別（AI質問のラベル付けに使う）
  // hasLineReply: LINE返信AI由来の例からも削除されたか（AIX/通常が混在するクラスタの注記用）
  type Cluster = { phrase: string; convIds: Set<string>; sampleAiDraft?: string; sampleSentReply?: string; aixActions: Set<string>; hasLineReply: boolean };
  const clusters: Cluster[] = [];
  for (const ex of filteredRecent) {
    // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
    if (isTestConversation(ex.conversation_id as string | null)) continue;
    const draftSentences = splitSentences((ex.ai_draft as string) ?? "");
    const sentSentences = splitSentences((ex.sent_reply as string) ?? "");
    const sentNorm = ((ex.sent_reply as string) ?? "").replace(/\s+/g, "");
    const convId = (ex.conversation_id as string | null) ?? `example:${ex.id as string}`;
    // AIX由来の例はアクション種別を記録（aix_action が未設定の旧レコードは conversation_state で代用）
    const exAixAction = (ex.entry_source as string | null) === "aix_action"
      ? ((ex.aix_action as string | null) || (ex.conversation_state as string | null) || "aix")
      : null;
    for (const sentence of draftSentences) {
      if (sentNorm.includes(sentence.replace(/\s+/g, ""))) continue; // そのまま残っている
      if (sentSentences.some((t) => textSimilarity(sentence, t) >= 0.85)) continue; // 言い換えで残っている
      // 完全一致 or 類似度>0.85 は同一フレーズとしてクラスタに集約
      const cluster = clusters.find((c) => c.phrase === sentence || textSimilarity(c.phrase, sentence) > 0.85);
      if (cluster) {
        cluster.convIds.add(convId);
        if (exAixAction) cluster.aixActions.add(exAixAction); else cluster.hasLineReply = true;
      } else {
        clusters.push({
          phrase: sentence,
          convIds: new Set([convId]),
          sampleAiDraft: (ex.ai_draft as string) ?? undefined,
          sampleSentReply: (ex.sent_reply as string) ?? undefined,
          aixActions: new Set(exAixAction ? [exAixAction] : []),
          hasLineReply: !exAixAction,
        });
      }
    }
  }

  // ② 別の conversation_id で2件以上削除 = 反復削除フレーズ（1回あたり最大10件処理）
  const repeated = clusters.filter((c) => c.convIds.size >= 2).slice(0, 10);
  if (repeated.length === 0) return { detected: 0, demoted: 0 };

  // ③ category='phrase' のナレッジを一括取得して照合（テキスト比較のみ・embedding不使用）
  // 改善③: hypothesis_status='confirmed'（実績で正しさが検証済み）のナレッジは降格対象から除外する
  //         （降格せず ai_feedback_items への起票のみで竹内さんに確認を仰ぐ）
  const { data: phraseRules } = await supabase
    .from("ai_reply_knowledge")
    .select("id, content, importance")
    .eq("category", "phrase")
    .neq("hypothesis_status", "confirmed")
    .limit(500);

  let demoted = 0;
  for (const cluster of repeated) {
    const phrase = cluster.phrase;
    const phraseNorm = phrase.replace(/\s+/g, "");
    const matchedIds = new Map<string, number>(); // knowledge id → importance

    for (const rule of phraseRules ?? []) {
      const contentNorm = ((rule.content as string) ?? "").replace(/\s+/g, "");
      if (!contentNorm) continue;
      if (
        contentNorm.includes(phraseNorm) ||
        phraseNorm.includes(contentNorm) ||
        textSimilarity(phrase, (rule.content as string) ?? "") > 0.85
      ) {
        matchedIds.set(rule.id as string, (rule.importance as number) ?? 7);
      }
    }

    // phrase 以外のカテゴリでも content にフレーズをそのまま含むナレッジは照合対象
    // 改善③: confirmed（検証済み）と principle（絶対ルール）は無差別降格の対象外
    //         （該当時は降格せず ai_feedback_items 起票のみ = 竹内さんの判断に委ねる）
    const esc = phrase.replace(/[%_\\]/g, "\\$&");
    const { data: containRules } = await supabase
      .from("ai_reply_knowledge")
      .select("id, importance")
      .ilike("content", `%${esc}%`)
      .neq("hypothesis_status", "confirmed")
      .neq("category", "principle")
      .limit(10);
    for (const rule of containRules ?? []) {
      if (!matchedIds.has(rule.id as string)) matchedIds.set(rule.id as string, (rule.importance as number) ?? 7);
    }

    // ④ 降格: importance を min(現値, 3) に（rejected は保持・降格のみ / 物理削除しない）
    for (const [ruleId, imp] of matchedIds) {
      if (imp > 3) {
        const { error: demoteError } = await supabase
          .from("ai_reply_knowledge")
          .update({ importance: 3 })
          .eq("id", ruleId);
        if (!demoteError) demoted++;
      }
    }

    // ⑤ ai_feedback_items へ起票（既存スキーマ: question/category/evidence を使用）
    //    対象フレーズ部分（「フレーズ…）で dedup し、同じフレーズを毎日重複起票しない
    // AIX由来のクラスタは【AIX: 物件オススメ】等のラベルをタイトルに付け、質問と文脈の取り違えを防ぐ
    const aixLabels = [...new Set([...cluster.aixActions].map(aixActionLabel))];
    const isAixCluster = aixLabels.length > 0;
    const aixLabelText = aixLabels.join("・");
    const aixTag = isAixCluster ? `【AIX: ${aixLabelText}】` : "";
    const aixNote = isAixCluster
      ? `\n※この修正はAIXボタン（${aixLabelText}）で生成した文への修正です${cluster.hasLineReply ? "（LINE返信AIの修正例も含む）" : ""}`
      : "";
    const question = `❓${aixTag}【削除フレーズのルール確認】\n\n━━ 削除されたフレーズ ━━\n「${phrase.slice(0, 60)}」\n${cluster.convIds.size}件の別会話でスタッフが削除${aixNote}\n\n━━ 削除の実例（代表1件）━━\n■ AIが出した文\n${(cluster.sampleAiDraft ?? '').slice(0, 400) || '（記録なし）'}\n\n■ スタッフが修正した文\n${(cluster.sampleSentReply ?? '').slice(0, 400) || '（修正なし・AI文をそのまま使用）'}\n\n━━ なぜ確認が必要か ━━\n「${phrase.slice(0, 60)}」が${cluster.convIds.size}件の異なる会話でスタッフに削除されています。このフレーズを使う場面・使わない場面のルールが未定義のため、AIが不適切な場面でも出してしまっています。\n\n❓ このフレーズの削除ルールを具体的に定義してください\n■ 削除する場面（使わない場面）：「○○の場合は削除する」を具体的に\n■ 残す場面（使う場面）：「○○の場合は残す / AIXボタン○○で代わりに出す」を具体的に\n■ このフレーズ自体をプロンプトから完全に除外すべきですか？（はい/いいえ）`;
    // dedup はタイトルではなく「対象フレーズ」で行う（AIXタグ付与によるタイトル変化で旧起票と重複しないように）
    const phraseKey = phrase.slice(0, 40).replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
    const { data: existing } = await supabase
      .from("ai_feedback_items")
      .select("id")
      .in("status", ["pending", "answered", "applied"])
      .ilike("question", `%「${phraseKey}%`)
      .limit(1);
    if (existing && existing.length > 0) continue;

    await insertAiQuestion({
      question,
      speculation: `特定顧客向けの特殊ケース返信が、文脈を剥がされて汎用フレーズとして学習された可能性があります${isAixCluster ? `（AIXボタン「${aixLabelText}」の生成文由来）` : ""}`,
      category: "prompt_ambiguity",
      evidence: `直近14日で${cluster.convIds.size}件の別会話から削除${isAixCluster ? ` / 由来: AIXボタン（${aixLabelText}）` : ""} / 降格ナレッジID: ${matchedIds.size > 0 ? [...matchedIds.keys()].join(", ") : "該当なし"}`,
      confidence: "high",
      status: "pending",
      // 由来の構造化記録: UIバッジ表示と ai-feedback の回答反映先分類が参照する（【AIX:】タグは旧UI互換の表示用）
      entry_source: isAixCluster ? "aix_action" : "line_reply",
      aix_action: isAixCluster ? [...cluster.aixActions].join(",") : null,
      // 削除フレーズクラスタは複数会話・複数ナレッジ横断のため単一のフェーズ・重要度を特定できない
      phase: null,
      importance: null,
    });
  }

  return { detected: repeated.length, demoted };
}

// ── 申込到達会話の自動学習を起こす（1か所）──
// learned_at 未設定の申込段階会話があれば /api/analyze-applying を起動する（失敗してもメイン処理は止めない・
// analyze-applying 側の learned_at 冪等ガードで多重起動も安全）。
// 2027-01-02 流れの点検 ⑧「analyze-applying が 12-30 23:24 から止まっている」: 起こす所が「処理対象なし」と
//   maintain の早く戻る道より後ろにだけあったため、年末年始で差分0の回が続くと申込の学びが起きなかった。
//   早く戻る道でも after() で起こす（waitMs は送り出しを確かにするために待つ上限・本の道は従来どおり待たない 0）。
async function triggerApplyingLearn(cronSecret: string | undefined, waitMs: number): Promise<void> {
  try {
    const { count: applyingPending, error: applyingErr } = await supabase
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .in("status", ["applying", "approved", "application", "screening", "contract"])
      .is("learned_at", null);
    if (applyingErr || (applyingPending ?? 0) === 0) return;
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
      ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
    const sent = fetch(`${baseUrl}/api/analyze-applying`, {
      method: "POST",
      headers: cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {},
    }).then(() => undefined, () => undefined);
    if (waitMs > 0) await Promise.race([sent, new Promise<void>((r) => setTimeout(r, waitMs))]);
  } catch { /* ignore - 申込学習トリガー失敗はメイン処理を止めない */ }
}

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  const runLogId = await startCronLog("analyze-diffs");
  resetAiQuestionGuard(); // ウォームスタートで前回実行の起票カウントが残らないようリセット
  try {
  // ?limit=N で件数を指定可能（デフォルト4・最大200）
  // 1件あたりLLM最大3回（各最悪30秒×リトライ）＋前処理が無計測のため、デフォルトを小さくして
  // タイムアウト起因の強制kill（diff_analyzed_at が処理済みのまま残る・cron_run_logs が ok=null）を防ぐ。
  // ※ limit はメインループ（line_reply）と⑥AIX第2パス（aix_action）の両方に適用される点に注意
  const url = new URL(req.url);
  const limitParam = url.searchParams.get("limit");
  const limit = limitParam ? Math.min(parseInt(limitParam, 10) || 4, 200) : 4;
  const mode = url.searchParams.get("mode"); // "maintain" = メンテナンスのみ・差分学習ループをスキップ

  // 未処理の差分を古い順（created_at ASC）で取得。
  // 以前は「最新N件（is_starred優先→created_at DESC）」だったため、新着差分に押し出された
  // 古い未分析差分が永久に処理されなかった。古い順に処理することで diff_analyzed_at IS NULL の
  // バックログを毎回先頭から確実に消化し、取りこぼしを防ぐ（1回あたりの上限 limit は維持）。
  const { data: examples, error: examplesError } = await supabase
    .from("ai_reply_examples")
    .select("id, conversation_id, customer_message, ai_draft, sent_reply, conversation_state, is_starred, ai_components, reply_angle")
    .eq("was_ai_modified", true)
    .is("diff_analyzed_at", null)
    .not("ai_draft", "is", null)
    .not("sent_reply", "is", null)
    // 2026-09-11 データ衛生: 生成失敗文の下書きを「AIの誤り」として差分分析しない（両列 NOT NULL 前提。行は削除しない）
    .not("ai_draft", "like", EXCLUDE_FAILED_SENT_LIKE)
    .not("sent_reply", "like", EXCLUDE_FAILED_SENT_LIKE)
    // AIX生成文を除外しLINE返信AI由来のみ対象にする（entry_source で明示的に区分）
    .eq("entry_source", "line_reply")
    .order("created_at", { ascending: true })
    .limit(limit);

  // DBエラーを空配列として握りつぶさず、明示的にエラーを返す
  if (examplesError) {
    await finishCronLog(runLogId, false, undefined, examplesError.message);
    return NextResponse.json({ ok: false, error: examplesError.message }, { status: 500 });
  }

  // 【タイムガード1/N件問題対策】処理順をシャッフル（Fisher-Yates・2026-08-18追加）。
  // created_at ASC の先頭に重い/失敗しやすいexampleが居座ると、毎回タイムガード発動までに
  // 先頭の同じ1件しか処理できず、残りが飢餓状態になる。取得セット（古い順の上位limit件）は
  // 維持しつつ処理順だけランダム化し、全exampleに処理機会を与える。
  for (let i = examples.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [examples[i], examples[j]] = [examples[j], examples[i]];
  }

  // 成約済み・終了済み会話（DRAFT_SKIP_STATUSES・is_post_apply=true）をpost-filterで除外
  // conversation_id でconversationsを参照してステータスを確認する
  if (examples.length > 0) {
    const _closedIds = await excludeClosedConversationIds(
      examples as Array<{ conversation_id?: string | null }>
    );
    if (_closedIds.size > 0) {
      examples.splice(0, examples.length, ...examples.filter((e) => {
        const cid = (e as { conversation_id?: string | null }).conversation_id ?? null;
        return !cid || !_closedIds.has(cid);
      }));
    }
  }
  // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
  examples.splice(0, examples.length, ...examples.filter((e) => !isTestConversation((e as { conversation_id?: string | null }).conversation_id ?? null)));

  // ── ⑥ AIX編集差分の第2パス用フェッチ（2026-08追加）──
  // メインループは entry_source='line_reply' のみ対象のため、スタッフがAIX生成文を修正した差分
  // （entry_source='aix_action'・was_ai_modified=true）が一切学習されていなかった
  // （LINE返信5,804件学習 vs AIX 227件の格差の主因）。メインループ後の第2パスで同様に差分分析し、
  // conversation_state に aix_action の値を入れてナレッジ化する（AIX側の取得クエリ・⑦AIX昇格バッチが拾える形）。
  // ※ entry_source の実値は 'line_reply' | 'aix_action' の2種のみ（save-reply-example が whitelist で正規化。
  //    'aix_edit' という値は存在しない）。編集有無は was_ai_modified で判別する。
  const { data: aixExamples, error: aixExamplesError } = await supabase
    .from("ai_reply_examples")
    .select("id, conversation_id, customer_message, ai_draft, sent_reply, conversation_state, aix_action, is_starred, created_at")
    .eq("was_ai_modified", true)
    .is("diff_analyzed_at", null)
    .not("ai_draft", "is", null)
    .not("sent_reply", "is", null)
    .eq("entry_source", "aix_action")
    .order("created_at", { ascending: true })
    .limit(limit);
  if (aixExamplesError) {
    // ⑥は補助学習パスのため、フェッチ失敗でも run 全体は落とさない（メインループは実行する）
    console.warn("[analyze-diffs] ⑥AIX差分フェッチ失敗（第2パスをスキップ）:", aixExamplesError.message);
  }
  // ⑥AIX第2パスもメインループと同様に処理順をシャッフル（先頭固着による飢餓防止）
  if (aixExamples) {
    // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
    aixExamples.splice(0, aixExamples.length, ...aixExamples.filter((e) => !isTestConversation((e as { conversation_id?: string | null }).conversation_id ?? null)));
    // 2026-11-28 作業員L（統括役の決め3・申込以降を学びに使わない）: AIX の手本には検索の外（rag_excluded）の印が無い＝申込の期間（deal_outcomes の applied_at〜ended_at）の
    //   AIX の直しからも、お客様の発言を trigger_example にしたナレッジを作って埋め込んでいた（前の30日の aix_action 692行のうち 171行が申込の期間）。
    //   AIX_DIFF_LEARN_SKIP_APPLY=on（既定 off・段階で読む）の時だけ、申込の期間の行を外し、その行は diff_analyzed_at を付けて取り直さない（読めない時は外す側）
    if (aixExamples.length && await stageOnNow("AIX_DIFF_LEARN_SKIP_APPLY", null)) {
      const convIds = [...new Set(aixExamples.map((e) => (e as { conversation_id?: string | null }).conversation_id).filter((c): c is string => !!c))];
      const { data: outs, error: outErr } = convIds.length ? await supabase.from("deal_outcomes").select("conversation_id, applied_at, ended_at").in("conversation_id", convIds).not("applied_at", "is", null) : { data: [], error: null };
      const winOf = new Map<string, Array<{ applied_at: string | null; ended_at: string | null }>>();
      for (const o of (outs ?? []) as Array<{ conversation_id: string; applied_at: string | null; ended_at: string | null }>) winOf.set(o.conversation_id, [...(winOf.get(o.conversation_id) ?? []), o]);
      const skip = aixExamples.filter((e) => { const r = e as { conversation_id?: string | null; created_at?: string | null }; return !!outErr || (!!r.conversation_id && inApplyWindow(winOf.get(r.conversation_id) ?? [], r.created_at ?? "")); });
      if (skip.length) {
        const ids = skip.map((e) => (e as { id: string }).id);
        await supabase.from("ai_reply_examples").update({ diff_analyzed_at: new Date().toISOString() }).in("id", ids);
        console.info(JSON.stringify({ tag: "analyze-diffs:aix-skip-apply", n: ids.length, readFailed: !!outErr }));
        aixExamples.splice(0, aixExamples.length, ...aixExamples.filter((e) => !ids.includes((e as { id: string }).id)));
      }
    }
    for (let i = aixExamples.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [aixExamples[i], aixExamples[j]] = [aixExamples[j], aixExamples[i]];
    }
  }

  let processed = 0;
  let learned = 0;
  const now = new Date().toISOString();

  // ══ 【タイムアウト対策】後半処理（stale decay・ポジティブ強化B/C）を
  //    メインループの「前」に実行する。以前はループの後にあり、ループが60秒を使い切ると
  //    一度も実行されず decay が永遠に走らなかった。══
  // ※ LEARN-* → ai_prompt_rules 同期バッチは廃止済み（Phase2）

  let demotedConfirmed = 0;

  // ── ④ confirmed 再検証: 直近フィードバックで wrong 比率≥50%（計4件以上）→ hypothesis に差し戻し ──
  // 「昔は正しかったが今は違う」ルールを自動検出。市況変化・方針変更で陳腐化した confirmed を救出する。
  try {
    const { data: confirmedRules2 } = await supabase
      .from("ai_reply_knowledge")
      .select("id, title, content, correct_count, wrong_count, conversation_state, importance")
      .eq("hypothesis_status", "confirmed")
      .limit(300);

    for (const rule of confirmedRules2 ?? []) {
      const correct = (rule.correct_count as number) ?? 0;
      const wrong   = (rule.wrong_count   as number) ?? 0;
      const total   = correct + wrong;
      if (total < 4) continue;
      if (wrong / total < 0.5) continue;
      // 外れ率50%超え → confirmed を剥奪して hypothesis に差し戻す
      await supabase.from("ai_reply_knowledge")
        .update({ hypothesis_status: "hypothesis" })
        .eq("id", rule.id as string);
      demotedConfirmed++; // demotedConfirmed は外側のスコープで集計

      // Part C demotion-time: knowledge_brushup 提案を起票（重複防止）
      const brushupTitle = `要ブラッシュアップ: ${(rule.title as string).slice(0, 35)}`;
      const { data: existsBrushup } = await supabase
        .from("aix_feature_suggestions")
        .select("id")
        .eq("suggestion_type", "knowledge_brushup")
        .ilike("suggested_title", `${brushupTitle.slice(0, 30).replace(/[%_\\]/g, "\\$&")}%`)
        .limit(1);
      if (!existsBrushup || existsBrushup.length === 0) {
        await supabase.from("aix_feature_suggestions").insert({
          suggestion_type: "knowledge_brushup",
          suggested_title: brushupTitle,
          description: `「${(rule.title as string).slice(0, 50)}」が confirmed から差し戻されました（RLHF wrong率${Math.round(wrong / total * 100)}%）。内容を見直して再確認してください。`,
          implementation_notes: JSON.stringify({ knowledge_id: rule.id as string }),
          status: "pending",
          proposal_category: "knowledge_quality",
        });
      }

      // ai_feedback_items に再確認質問を起票（重複防止）
      const question = `❓【教えてください】confirmed ルールの妥当性を再確認してください\n\n■ 使われそうな場面\n会話フェーズ「${String((rule as Record<string, unknown>).conversation_state ?? '不明')}」でAIが返信を生成する際にこのルールが参照されていますが、直近のフィードバックで外れが続いています。\n\n━━ 対象ナレッジ ━━\n「${(rule.title as string).slice(0, 50)}」\n\n━━ ルール内容 ━━\n${String((rule.content as string) ?? '').slice(0, 300) || '（内容なし）'}\n\n━━ なぜ確認が必要か ━━\nこのルールは過去に confirmed（確認済み）になりましたが、直近のフィードバックで外れ率が ${Math.round(wrong / total * 100)}% に達しています（correct:${correct}件 / wrong:${wrong}件）。市況変化・方針変更でルールが陳腐化している可能性があります。\n\n❓ 竹内さんへの質問\n① このルールは今も正しいですか？問題があれば修正内容を教えてください。\n② 外れ率が高い原因として心当たりはありますか？（方針変更・特殊ケースの混入など）`;
      const dedupKey = question.slice(0, 50).replace(/[%_\\]/g, "\\$&");
      const { data: existsFb } = await supabase
        .from("ai_feedback_items")
        .select("id")
        .in("status", ["pending", "answered", "applied"])
        .ilike("question", `${dedupKey}%`)
        .limit(1);
      if (!existsFb || existsFb.length === 0) {
        await insertAiQuestion({
          question,
          speculation: `このルールは過去に confirmed になりましたが、直近のRLHFフィードバックで外れ率が50%を超えました（correct:${correct}件, wrong:${wrong}件）。市況変化・ルール陳腐化の可能性があります。`,
          category: "knowledge_gap",
          evidence: `correct:${correct}, wrong:${wrong}, 外れ率:${Math.round(wrong / total * 100)}%`,
          confidence: "high",
          status: "pending",
          phase: (rule.conversation_state as string | null) ?? null,
          importance: (rule.importance as number | null) ?? null,
        });
      }
    }
  } catch { /* ignore - confirmed再検証失敗はメイン処理を止めない */ }

  // ── ⑦ AIX系 hypothesis の自動昇格（2026-08追加）──
  // LINE返信系には ⑤ Tier1/Tier2・AUTO-JUDGE の昇格経路があるが、AIX由来のナレッジには
  // 自動昇格の仕組みがなく hypothesis のまま滞留していた（2026-08時点で約103件）。
  // ai_reply_knowledge に action_type カラムは存在せず、AIX系は conversation_state に
  // AIXアクション名（property_recommendation / viewing_invite / application_invite 等・
  // property_check_result_available のようなサブキー付き含む）が入ることで区別されるため、
  // AIX_ACTION_QUESTION_LABELS のキー前方一致で判定する。
  // 昇格条件: apply_count>=2（②-2 で設定した ⑤ と同じ閾値）かつ 外れ率（wrong/apply）<25%
  // → confirmed に昇格し importance を最低 7 へ引き上げ（promoteToConfirmed 内で実施）。
  // AIX系は correct_count が積まれる経路が乏しいため ⑤ の correct_count>=2 条件は課さない。
  // ⑤ より先に実行することで、昇格済みルールに ⑤ が重複して Tier2 承認質問を起票するのを防ぐ。
  let promotedAix = 0;
  try {
    const AIX_STATE_PREFIXES = [...Object.keys(AIX_ACTION_QUESTION_LABELS), "application_invite"];
    const isAixState = (state: string | null): boolean =>
      !!state && AIX_STATE_PREFIXES.some((k) => state === k || state.startsWith(k + "_"));
    const { data: aixCandidates } = await supabase
      .from("ai_reply_knowledge")
      .select("id, title, content, conversation_state, importance, apply_count, wrong_count")
      .eq("hypothesis_status", "hypothesis")
      .gte("apply_count", 2)
      .order("apply_count", { ascending: false })
      .limit(500);
    for (const rule of aixCandidates ?? []) {
      const state = (rule.conversation_state as string | null) ?? null;
      if (!isAixState(state)) continue;
      const applyCount = (rule.apply_count as number) ?? 0;
      const wrong = (rule.wrong_count as number) ?? 0;
      if (applyCount < 2) continue;
      if (wrong / applyCount >= 0.25) continue; // 外れ率25%以上は昇格しない（⑤と同基準）
      await promoteToConfirmed(rule.id as string, "analyze_diffs_aix_auto", {
        title: (rule.title as string) ?? "",
        content: (rule.content as string) ?? "",
        conversation_state: state,
        importance: (rule.importance as number) ?? 0,
      });
      promotedAix++;
    }
  } catch { /* AIX昇格失敗はメイン処理を止めない */ }

  // ── ⑤ hypothesis → confirmed 自動昇格 ──
  // correct_count>=2 かつ wrong率<0.25 かつ apply_count>=2 の hypothesis ルールを confirmed に昇格する。
  // ②-2 昇格経路復旧（2026-08）: 旧閾値（correct>=5 / apply>=5 / wrong率<30%）は hypothesis の
  // 平均 apply 回数 0.5 という実態に対して高すぎ、直近10日 promoted=0 の原因だったため引き下げ。
  // Tier 1: importance>=9 かつ apply>=8 かつ correct>=6 かつ wrong率<15% かつ内容明確 → サイレント昇格（確認不要）
  // Tier 2: それ以外 → ask-then-promote。昇格はせず ai_feedback_items に事前承認質問を起票し、
  //         竹内さんの回答（ai-feedback の [knowledge_id:] closed-loop）で confirmed に昇格する
  let promoted = 0;
  let promotedSilent = 0;
  let promotionAsked = 0;
  try {
    const { data: promotionCandidates } = await supabase
      .from("ai_reply_knowledge")
      .select("id, title, content, conversation_state, importance, correct_count, wrong_count, apply_count")
      .eq("hypothesis_status", "hypothesis")
      .gte("correct_count", 2)
      .gte("apply_count", 2)
      .limit(50);

    for (const rule of promotionCandidates ?? []) {
      const correct = (rule.correct_count as number) ?? 0;
      const wrong = (rule.wrong_count as number) ?? 0;
      const applyCount = (rule.apply_count as number) ?? 0;
      const ruleImportance = (rule.importance as number) ?? 0;
      const wrongRate = correct + wrong > 0 ? wrong / (correct + wrong) : 0;
      if (wrongRate >= 0.25) continue; // 外れ率25%以上は昇格しない（②-2: 30%→25%に厳格化とセットで母数条件を緩和）

      // ── Tier 1: サイレント昇格（フィードバック起票なし）──
      // 条件: importance>=9 かつ apply>=8 かつ correct>=6 かつ wrong率<15% かつ内容明確
      const isTier1 = ruleImportance >= 9 && applyCount >= 8 && correct >= 6 && wrongRate < 0.15
        && isContentClear((rule.title as string) ?? "");

      // H-2: promoted_by / promoted_at を記録して昇格（promoteToConfirmed に一元化）。
      // Tier1 のみサイレント昇格（ai_prompt_rules への即時同期あり）。
      // Tier2 は昇格せず hypothesis のまま、事前承認質問のみ起票する（ask-then-promote）。
      if (isTier1) {
        await promoteToConfirmed(
          rule.id as string,
          "analyze_diffs_tier1",
          {
            title: rule.title as string,
            content: (rule.content as string) ?? "",
            conversation_state: (rule.conversation_state as string | null) ?? null,
            importance: ruleImportance,
          }
        );
        promoted++;
        promotedSilent++;
        continue; // ai_feedback_items 起票をスキップ
      }

      // ── Tier 2: 事前承認質問を起票（ask-then-promote）──
      // [knowledge_id:] プレフィックスは ai-feedback 回答時の closed-loop に使用。
      // 竹内さんが OK と回答（choice='new' または省略）すると ai-feedback/route.ts が
      // hypothesis → confirmed に昇格させる。ここでは昇格しない。
      const question = `[knowledge_id:${rule.id as string}]\n✅「${(rule.title as string).slice(0, 60)}」\n[${(rule.conversation_state as string) ?? '不明'}フェーズ] correct:${correct}回 / apply:${applyCount}回 / 外れ率${Math.round(wrongRate * 100)}%。confirmedに昇格してOKですか？\n※ルール: ${String((rule.content as string) ?? '').slice(0, 120) || '（内容なし）'}`;
      const dedupKey = question.slice(0, 50).replace(/[%_\\]/g, "\\$&");
      const { data: existsFb } = await supabase
        .from("ai_feedback_items")
        .select("id")
        .in("status", ["pending", "answered", "applied"])
        .ilike("question", `${dedupKey}%`)
        .limit(1);
      if (!existsFb || existsFb.length === 0) {
        const inserted = await insertAiQuestion({
          question,
          speculation: `correct_count>=${correct}件 かつ apply_count>=${applyCount}件 かつ 外れ率${Math.round(wrongRate * 100)}%のため昇格基準を満たした。承認回答で knowledge_id=${rule.id as string} を confirmed に昇格する（ask-then-promote）。`,
          category: "knowledge_gap",
          evidence: `knowledge_id:${rule.id as string}, correct:${correct}, wrong:${wrong}, apply:${applyCount}, 外れ率:${Math.round(wrongRate * 100)}%`,
          confidence: "high",
          status: "pending",
          phase: (rule.conversation_state as string | null) ?? null,
          importance: (rule.importance as number | null) ?? null,
        });
        if (inserted) promotionAsked++;
      }
    }
  } catch { /* 昇格失敗はメイン処理を止めない */ }

  // ── stale decay: 90日間 used_count=0 のルールを自動 rejected に ──
  // apply_count>=5 判定(RPC)だけでは使われないまま放置されたルールは永遠に残る。
  // 一度も使われず90日経過 → 実運用に合わない可能性が高い → hypothesis_status=rejected
  // MED-02: correct_count>0 のルールは decay 対象外（一度でも正しく使われた実績あり = まだ有効）
  // S04: apply_count>0 条件追加 — 一度も検索でヒットしていないルールは除外。
  //      greeting_viewing / property_check_result_vacate_date 等の稀少ステートは90日以内に
  //      発火チャンスがなく rejected 化する恐れがあるため、apply 実績のあるルールのみを対象とする。
  try {
    const staleThreshold = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    await supabase
      .from("ai_reply_knowledge")
      .update({ hypothesis_status: "rejected" })
      .lte("importance", 8)                          // importance=9以外を対象（F09: update-knowledgeの物理削除範囲と統一）
      .eq("used_count", 0)                          // 一度も使われていない
      .eq("correct_count", 0)                       // MED-02: 正答実績があるルールは除外
      .gt("apply_count", 0)                         // S04: apply実績がないルールは対象外（稀少ステート保護）
      // 90日判定: last_applied_at があればそちら、なければ created_at で判定
      // （= 最後にapplyされてから90日経過したルールのみ decay。作成が古くても最近applyされていれば残す）
      .or(`and(last_applied_at.is.null,created_at.lt.${staleThreshold}),last_applied_at.lt.${staleThreshold}`)
      .neq("hypothesis_status", "confirmed")        // 確認済みは除外
      .neq("hypothesis_status", "rejected");        // 既にrejectは除外
  } catch { /* decay 失敗は無視して処理を続ける */ }

  // ── F06: importance=9 の放置ルールを 180 日で soft-delete ──
  // importance=9 は通常の stale decay（lt("importance", 8)）と物理削除（update-knowledge cron）の
  // 両方から除外されるため、際限なく蓄積する。180日未使用なら rejected へ。
  try {
    const staleThreshold180 = new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString();
    await supabase
      .from("ai_reply_knowledge")
      .update({ hypothesis_status: "rejected" })
      .eq("importance", 9)
      .eq("used_count", 0)
      .eq("correct_count", 0)
      .gt("apply_count", 0)                         // BUG-03: 90日decayと同様、apply実績ゼロは除外
      // 180日判定: last_applied_at があればそちら、なければ created_at（90日decayと同方式）
      .or(`and(last_applied_at.is.null,created_at.lt.${staleThreshold180}),last_applied_at.lt.${staleThreshold180}`)
      .neq("hypothesis_status", "confirmed")
      .neq("hypothesis_status", "rejected");
  } catch { /* ignore */ }

  // ── ポジティブ強化 B: correct_count >= 3 のルールを importance 昇格 ──
  // タイムアウト対策でループ前に移動。処理対象がある実行のみ昇格する
  // （旧 (learned+processed)>0 ガードと同等 — 処理対象ゼロの実行では走らず二重実行を防止）
  if ((examples?.length ?? 0) > 0) try {
    // M-2: 7日クールダウン — 直近7日以内にブースト済みのルールは再ブーストしない
    // （correct_count>=3 のルールが実行のたびに +1 され続けて importance がインフレするのを防ぐ）
    const boostCooldownBefore = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const { data: correctRules } = await supabase
      .from("ai_reply_knowledge")
      .select("id, importance, apply_count, correct_count, wrong_count, last_boosted_at")
      .gte("correct_count", 3)
      .lt("importance", 9)
      .neq("hypothesis_status", "rejected")
      .order("correct_count", { ascending: false })
      .limit(50);
    for (const rule of correctRules ?? []) {
      // correct_count>=3 でも apply_count に対する正解率が低い/外れ率が高いルールは昇格しない
      if (!isBoostEligible(rule as BoostStats)) continue;
      // 7日以内に既にブーストされていたらスキップ
      const lastBoostedAt = rule.last_boosted_at as string | null;
      if (lastBoostedAt && lastBoostedAt >= boostCooldownBefore) continue;
      await supabase.from("ai_reply_knowledge")
        .update({
          importance: Math.min(9, (rule.importance as number) + 1),
          last_boosted_at: new Date().toISOString(),
        })
        .eq("id", rule.id);
    }
  } catch { /* ignore */ }

  // ── ポジティブ強化 C: 過去30日の変更率（mod_rate）でステート単位スコア調整 ──
  // タイムアウト対策でループ前に移動。処理対象がある実行のみスコア調整する
  // 変更率 <= 20% = AIが当たり続けている → 上位ルール +1
  // 変更率 >= 70% = AIが外れ続けている → 下位ルール -1
  if ((examples?.length ?? 0) > 0) try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    // M-2同様の7日クールダウン（強化Bと同じ last_boosted_at を使い回す）
    // maintainが毎日実行されるたびに同じルールが±1され続けて importance が9/5に張り付くのを防ぐ
    const modRateCooldownBefore = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
    const { data: examples30 } = await supabase
      .from("ai_reply_examples")
      .select("conversation_state, was_ai_modified, conversation_id")
      .eq("entry_source", "line_reply")
      .gte("created_at", thirtyDaysAgo)
      .not("ai_draft", "is", null);

    if (examples30 && examples30.length >= 10) {
      const stateStats = new Map<string, { total: number; modified: number }>();
      for (const row of examples30) {
        // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
        if (isTestConversation(row.conversation_id as string | null)) continue;
        const s = row.conversation_state as string;
        if (!s) continue;
        const st = stateStats.get(s) ?? { total: 0, modified: 0 };
        st.total++;
        if (row.was_ai_modified) st.modified++;
        stateStats.set(s, st);
      }
      for (const [state, stats] of stateStats) {
        if (stats.total < 5) continue; // データ少なすぎる場合はスキップ
        const modRate = stats.modified / stats.total;
        // S03: .like('${state}%') → .in([state, ...compStates]) で兄弟ステートへの誤ブースト/降格を防止
        const compStates = (STATE_LEARNABLE[state] ?? []).map(c => `${state}_${c}`);
        const matchStates = [state, ...compStates];
        if (modRate <= 0.2) {
          // AIが当たり続けている → 上位ルールを +1（正解率ガード通過ルールのみ）
          const { data: topRules } = await supabase
            .from("ai_reply_knowledge")
            .select("id, importance, apply_count, correct_count, wrong_count")
            .in("conversation_state", matchStates)
            .lt("importance", 9)
            .neq("hypothesis_status", "rejected")
            .or(`last_boosted_at.is.null,last_boosted_at.lt.${modRateCooldownBefore}`) // 7日クールダウン
            .order("apply_count", { ascending: false })
            .limit(3);
          for (const rule of topRules ?? []) {
            if (!isBoostEligible(rule as BoostStats)) continue; // apply_count順の盲目ブースト防止
            await supabase.from("ai_reply_knowledge")
              .update({
                importance: Math.min(9, (rule.importance as number) + 1),
                last_boosted_at: new Date().toISOString(), // クールダウン起点を記録
              })
              .eq("id", rule.id);
          }
        } else if (modRate >= 0.7) {
          // AIが外れ続けている → 下位ルールを -1
          const { data: lowRules } = await supabase
            .from("ai_reply_knowledge")
            .select("id, importance")
            .in("conversation_state", matchStates)
            .gt("importance", 5)
            .neq("hypothesis_status", "confirmed")
            .or(`last_boosted_at.is.null,last_boosted_at.lt.${modRateCooldownBefore}`) // 7日クールダウン
            .order("apply_count", { ascending: true })
            .limit(3);
          for (const rule of lowRules ?? []) {
            await supabase.from("ai_reply_knowledge")
              .update({
                importance: Math.max(5, (rule.importance as number) - 1),
                last_boosted_at: new Date().toISOString(), // クールダウン起点を記録
              })
              .eq("id", rule.id);
          }
        }
      }
    }
  } catch { /* ignore */ }

  // mode=maintain は差分学習ループを使わないため、examples 0件でも早期リターンせず
  // 回帰センチネル（detectRepeatedDeletions）を必ず実行させる
  // ⑥AIX差分バックログがある場合も早期リターンしない（line_reply 側が0件の日でも第2パスを実行する。
  // DB実測では line_reply の未処理はほぼ0・aix_action の未処理が大半のため、この条件がないと⑥が動かない）
  const hasAixBacklog = !!aixExamples && aixExamples.length > 0;
  if (mode !== "maintain" && (!examples || examples.length === 0) && !hasAixBacklog) {
    // 処理対象ゼロでも同期・decayは上で実行済み。cron logも完了させる（ok=null放置を防ぐ）
    after(() => triggerApplyingLearn(cronSecret, 15_000)); // 2027-01-02 差分0の回でも申込の学びを起こす
    await finishCronLog(runLogId, true, { processed: 0, learned: 0, demotedConfirmed, promoted, promotedSilent, promotionAsked });
    return NextResponse.json({ ok: true, processed: 0, learned: 0, demotedConfirmed, promoted, promotedSilent, promotionAsked, message: `処理対象なし・confirmed差し戻し${demotedConfirmed}件・confirmed昇格${promoted}件（Tier1サイレント）・昇格承認起票${promotionAsked}件` });
  }

  // ── 回帰センチネル: メインの差分学習ループと並列実行 ──
  // LLM不使用（DBクエリ+ローカルテキスト比較のみ）のため maxDuration への影響は軽微
  const sentinelPromise = detectRepeatedDeletions().catch((e) => {
    console.error("[analyze-diffs] 回帰センチネル失敗:", e);
    return { detected: 0, demoted: 0 };
  });

  // mode=maintain の場合は差分学習ループをスキップしてメンテナンス処理のみ実行
  if (mode === "maintain") {
    const sentinel = await sentinelPromise;
    after(() => triggerApplyingLearn(cronSecret, 15_000)); // 2027-01-02 毎日 03:00 の maintain でも申込の学びを起こす
    await finishCronLog(runLogId, true, { processed: 0, learned: 0, demotedConfirmed, promoted, promotedSilent, promotionAsked, promotedAix });
    return NextResponse.json({
      ok: true, processed: 0, learned: 0, demotedConfirmed, promoted, promotedSilent, promotionAsked, promotedAix,
      sentinelDetected: sentinel.detected, sentinelDemoted: sentinel.demoted,
      message: `[maintain] 差分学習スキップ・メンテ処理のみ実行 — confirmed差し戻し${demotedConfirmed}件・昇格${promoted}件・AIX昇格${promotedAix}件・昇格承認起票${promotionAsked}件`,
    });
  }

  // ── メインループ: 30秒タイムガード付き（残り約30秒を後続処理・レスポンスに確保）──
  const startTime = Date.now();
  let timedOut = false;
  let judgeCount = 0; // 1クロン実行あたりの autoJudgeKnowledge 呼び出し回数上限管理
  let mergeJudgeCount = 0; // mergedルール品質チェック用スロット（MAX_JUDGE_PER_RUN枠とは独立・最大2件/実行）
  for (const ex of examples) {
    if (Date.now() - startTime > 40_000) {
      timedOut = true;
      console.warn(`[analyze-diffs] 40秒タイムガード発動 — ${processed}/${examples.length}件で打ち切り（残りは次回実行で処理）`);
      break;
    }
    // 1件の予期しないエラー（embedding生成・upsert・DB例外等）でメインループ全体が
    // 中断されないよう try-catch で囲む。エラー時はクレーム済みロック（diff_analyzed_at）を
    // 解放して次回cron実行でリトライさせる。
    try {
    const { id, conversation_id: exConversationId, customer_message, ai_draft, sent_reply, conversation_state, is_starred, ai_components, reply_angle } = ex as {
      id: string;
      conversation_id: string | null;
      customer_message: string;
      ai_draft: string;
      sent_reply: string;
      conversation_state: string;
      is_starred: boolean;
      ai_components: Record<string, string> | null;
      reply_angle: string | null;
    };

    // 楽観的ロック: diff_analyzed_at を今の時刻にセット（まだnullの場合のみ）
    // 2インスタンスが同時に同じレコードをフェッチしても、先にクレームした方のみ続行できる。
    // 後からきたインスタンスは count=0 になるためスキップし、LLM二重呼び出し・重複insertを防止する。
    const { data: claimData } = await supabase
      .from("ai_reply_examples")
      .update({ diff_analyzed_at: new Date().toISOString() })
      .eq("id", id)
      .is("diff_analyzed_at", null)
      .select("id");
    if (!claimData || claimData.length === 0) {
      // 別インスタンスが先にクレーム済み → スキップ
      continue;
    }

      // Brain コンテキスト取得（fail-open: 失敗時は null で analyzeDiff 系に渡す）
      // customer_intent / winning_pattern を含む共通ヘルパーに一元化
      const exBrainContext = await fetchBrainContext(exConversationId);

      // 2026-10-08 竹内「竹内のLINEか従業員のLINEかで考える方がかなり分析の質が変わる」: 返信の書き方の基準は竹内さん。
      //   直した所の表記が従業員（いただき・いたします等）の差分からは、言い回し・文体（phrase／style）を学ばない。構成（pattern／structure）＝中身だけ学ぶ。
      //   書き手は app/lib/staff-writer.writerFromEdit（下書きに無い表記の手掛かりだけで決める）。戻す: STAFF_WRITER_SPLIT=off
      const exWriter = staffWriterSplitEnabled() ? writerFromEdit(ai_draft, sent_reply) : null;
      const employeeEdit = exWriter?.writer === "employee";
      if (employeeEdit) console.log(JSON.stringify({ tag: "analyze-diffs:employee-edit", id, cues: exWriter?.cues }));

    // 完全一致はスキップ（構成が同じなので学習不要）
    if ((ai_draft ?? "").trim() === (sent_reply ?? "").trim()) {
      await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
      processed++;
      continue;
    }

    // 分割送信っぽい場合（sentReplyがaiDraftの40%未満かつ類似度50%以上）はスキップ
    const sim = textSimilarity((ai_draft ?? "").trim(), (sent_reply ?? "").trim());
    const likelySplit = (sent_reply ?? "").trim().length < (ai_draft ?? "").trim().length * 0.4 && sim >= 0.5;
    if (likelySplit) {
      await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
      processed++;
      continue;
    }

    // 【textSimilarity 案C+B】グレーゾーン（sim 0.7〜0.95）かつ意味的変化なし → Haiku で確認 → 誤学習スキップ
    // 数字・肯否変化のない言い回し差分（如何→いかが等）を誤学習させない
    if (sim >= 0.7 && sim < 0.95 && !hasSemanticChange(ai_draft ?? "", sent_reply ?? "")) {
      const same = await isMeaningfullySame(ai_draft ?? "", sent_reply ?? "");
      if (same) {
        // 意味的に同じ = AIが実質正解 → コンポーネントをポジティブ強化してスキップ
        if (ai_components) {
          const posLearnList = STATE_LEARNABLE[conversation_state] ?? [];
          for (const comp of posLearnList.slice(0, 3)) {
            if (!(ai_components as Record<string, string>)[comp]) continue;
            const { data: posRules } = await supabase
              .from("ai_reply_knowledge")
              .select("id, importance, apply_count, correct_count, wrong_count")
              .eq("conversation_state", `${conversation_state}_${comp}`)
              .order("apply_count", { ascending: false })
              .limit(2);
            for (const rule of posRules ?? []) {
              if (!isBoostEligible(rule as BoostStats)) continue; // 正解率不足の盲目ブースト防止
              const imp = (rule.importance as number) ?? 7;
              if (imp < 9) {
                await supabase.from("ai_reply_knowledge")
                  .update({ importance: Math.min(9, imp + 1) }).eq("id", rule.id);
              }
            }
          }
        }
        await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
        processed++;
        continue;
      }
    }

    // コンポーネント単位の2層学習
    // reply_angle="component_diff:pickup(phrase),invite(structure)" などが対象
    if (ai_components && reply_angle?.startsWith("component_diff:")) {
      const rawChanged = reply_angle.replace("component_diff:", "").split(",");

      // 新フォーマット "pickup(phrase)" / 旧フォーマット "pickup" に対応
      type CompChange = { comp: string; changeType: "phrase" | "structure" };
      const parsedChanges: CompChange[] = rawChanged.map(c => {
        const m = c.match(/^(\w+)\((\w+)\)$/);
        return m
          ? { comp: m[1], changeType: m[2] as "phrase" | "structure" }
          : { comp: c, changeType: "phrase" as const }; // 旧フォーマットはphrase扱い
      });

      // STATE_LEARNABLE / COMPONENT_NAMES はモジュールレベルで定義済み
      const learnableList = STATE_LEARNABLE[conversation_state] ?? STATE_LEARNABLE["property_send"] ?? [];
      const learnableSet = new Set(learnableList);
      // 従業員の直し（employeeEdit）は言い回しの変化（phrase）を学ばない・構成の変化（structure）だけ
      const learnableChanges = parsedChanges.filter(({ comp, changeType }) => learnableSet.has(comp) && !(employeeEdit && changeType === "phrase"));

      if (learnableChanges.length === 0) {
        // 固有情報コンポーネントのみ変化 → 学習不要
        await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
        processed++;
        continue;
      }

      // ── 誤差学習: 変化したコンポーネントをタイプ別に分析（最大2件）──
      const learnableChangedNames = new Set(learnableChanges.map(c => c.comp));
      // LLM失敗（null返却 = Anthropic一時障害・JSONパース失敗等）が1件でもあれば
      // 成功時マークをせずロック解放してリトライさせるためのフラグ
      let compLlmFailed = false;
      for (const { comp, changeType } of learnableChanges.slice(0, 2)) {
        const aiCompText = (ai_components as Record<string, string>)[comp] ?? "";
        if (!aiCompText || aiCompText.length < 5) continue;
        const compState = `${conversation_state}_${comp}`;
        const compName = COMPONENT_NAMES[comp] ?? comp;

        // phrase=文字変化（言い回し）/ structure=パターン変化（省略・構成変更）
        const compResult = changeType === "structure"
          ? await analyzeStructureDiff(customer_message, aiCompText, sent_reply, compState, compName, exBrainContext)
          : await analyzeComponentDiff(customer_message, aiCompText, sent_reply, compState, compName, exBrainContext);

        if (compResult === null) {
          // LLM失敗 → このexampleは成功扱いにしない（diff_analyzed_at をマークせずリトライ対象に残す）
          compLlmFailed = true;
          continue;
        }

        if (!compResult.skip && compResult.title && compResult.rule) {
          // GAP-6: policy型コンテンツ（禁止/絶対/必ず等の普遍的制約）はai_reply_knowledgeでなく
          // ai_prompt_rulesへ保存する。pgvector検索ではなくfetchPromptRulesで全会話に確実に注入される。
          if (isPolicyContent(compResult.rule) && changeType === "structure") {
            await supabase.from("ai_prompt_rules").upsert({
              rule_key: `DIFF-POLICY-COMP-${id}-${comp}`,
              action_type: "generate_reply",
              condition_key: null,
              condition_value: null,
              rule_text: compResult.rule.slice(0, 500),
              reason: `analyze-diffs コンポーネントdiff ポリシー検出: ${compResult.title}`.slice(0, 500),
              priority: 8,
              is_active: true,
              updated_at: new Date().toISOString(),
            }, { onConflict: "rule_key" }).then(() => {
              learned++;
            }, (e) => console.error("[analyze-diffs] DIFF-POLICY-COMP upsert失敗:", e));
            continue; // ai_reply_knowledgeパスをスキップ
          }
          const embInput = buildKnowledgeEmbeddingInput({
            trigger_example: customer_message,
            rule: compResult.rule,
            conversation_state: compState,
          });
          const embedding = await generateEmbedding(embInput);
          const imp = is_starred ? Math.min(9, diffImportance(sim) + 1) : diffImportance(sim);
          const upsertResult = await upsertKnowledge(supabase, {
            title: compResult.title,
            content: compResult.rule,
            // structure変化 → pattern（構成ルール） / phrase変化 → phrase（言い回しルール）
            category: changeType === "structure" ? "pattern" : "phrase",
            importance: imp,
            conversation_state: compState,
            source_example_id: id,
            ...(embedding ? { embedding } : {}),
          });
          if (upsertResult.result === "inserted" || upsertResult.result === "merged") learned++;
          // スマートナレッジフロー: 新規 INSERT 時の後処理
          if (upsertResult.result === "inserted" && upsertResult.id) {
            // H-2: Tier 1 昇格に実績要件（correct_count >= 2）を追加。
            // 一度も正解フィードバックを得ていないナレッジはフリーパスで confirmed にしない
            const { data: freshRow } = await supabase
              .from("ai_reply_knowledge")
              .select("correct_count")
              .eq("id", upsertResult.id)
              .maybeSingle();
            const freshCorrect = (freshRow?.correct_count as number | null) ?? 0;
            if (imp >= 9 && freshCorrect >= 2 && isContentClear(compResult.title)) {
              // GAP-7: policy型コンテンツ（禁止/絶対/必ず等）はai_prompt_rulesへ保存し、
              // ai_reply_knowledgeはhypothesisのまま維持（confirm昇格 = 二重注入になるためスキップ）
              if (isPolicyContent(compResult.rule)) {
                await supabase.from("ai_prompt_rules").upsert({
                  rule_key: `DIFF-POLICY-${upsertResult.id}`,
                  action_type: "generate_reply",
                  condition_key: null,
                  condition_value: null,
                  rule_text: compResult.rule.slice(0, 500),
                  reason: `analyze-diffs Tier1ポリシー検出: ${compResult.title}`.slice(0, 500),
                  priority: 8,
                  is_active: true,
                  updated_at: new Date().toISOString(),
                }, { onConflict: "rule_key" }).then(() => {}, (e) => console.error("[analyze-diffs] DIFF-POLICY upsert失敗:", e));
              } else {
                // Tier 1 サイレント昇格: importance>=9 + 正解実績2件以上 + 明確なアクションキーワードを含む
                await promoteToConfirmed(upsertResult.id, "analyze_diffs_tier1", {
                  title: compResult.title,
                  content: compResult.rule,
                  conversation_state: compState,
                  importance: imp,
                }).catch(() => {});
              }
            } else if (judgeCount < MAX_JUDGE_PER_RUN) {
              // AUTO-JUDGE: Sonnetで品質判定（Tier1未適用・importance>=7 のみ対象）
              judgeCount++;
              const { verdict, reason: judgeReason, existingRulesText: compExistingRules } = await autoJudgeKnowledge(upsertResult.id, compResult.title, compResult.rule, compState, imp, customer_message, exConversationId);
              if (verdict === "confirm") {
                // H-2: promoted_by='auto_judge' を記録して昇格
                await promoteToConfirmed(upsertResult.id, "auto_judge", {
                  title: compResult.title,
                  content: compResult.rule,
                  conversation_state: compState,
                  importance: imp,
                }).catch(() => {});
              } else if (verdict === "question" || verdict === "contradiction") {
                const contentPreview = compResult.rule.slice(0, 400);
                const reason = judgeReason || "内容の妥当性を確認したい";
                const draftPreview = (ai_draft ?? "").slice(0, 400);
                const sentPreview = (sent_reply ?? "").slice(0, 400);
                const angleLabel = getReplyAngleLabel(reply_angle);
                const questionText = verdict === "contradiction"
                  ? buildRuleConflictQuestion({
                      markerPrefix: `[knowledge_id:${upsertResult.id}]`,
                      newRule: {
                        title: compResult.title,
                        content: contentPreview,
                        phase: compState,
                        importance: imp,
                        applyCount: 0,
                        correctCount: 0,
                        wrongCount: 0,
                      },
                      existingRulesText: compExistingRules ?? "",
                      conflictReason: reason,
                    })
                  : `[knowledge_id:${upsertResult.id}]\n❓「${compResult.title.slice(0, 60)}」\n\nAI: 「${draftPreview.slice(0, 80).replace(/\n/g, ' ')}」→ スタッフ: 「${sentPreview.slice(0, 80).replace(/\n/g, ' ')}」\n\n[${compState}フェーズ] このルール、使う場面と使わない場面を「○○のとき〜する / △△のときは除外」の形で定義してください。\n※確認点: ${judgeReason.slice(0, 120)}`;
                const categoryVal = verdict === "contradiction" ? "knowledge_gap" : "prompt_ambiguity";
                // dedup: 同一 knowledge_id への質問が既にあれば再起票しない（クエリ失敗時は data=null → 起票にフォールバック）
                const { data: existingCompQ } = await supabase
                  .from("ai_feedback_items")
                  .select("id")
                  .in("status", ["pending", "answered", "applied"])
                  .ilike("question", `%[knowledge_id:${upsertResult.id}]%`)
                  .limit(1);
                if (!existingCompQ || existingCompQ.length === 0) {
                  await insertAiQuestion({
                    question: questionText,
                    speculation: `フェーズ: ${compState} / 重要度: ${imp}`,
                    category: categoryVal,
                    evidence: `AI案:\n${ai_draft ?? ""}\n\n送信文:\n${sent_reply ?? ""}\n\nangle: ${reply_angle ?? ""}\n類似度: ${Math.round(sim * 100)}%`,
                    confidence: "medium",
                    status: "pending",
                    phase: compState,
                    importance: imp,
                  });
                }
              }
              // verdict === "skip": hypothesis のまま（stale decayか⑤昇格バッチに委ねる）
            }
            // 矛盾検知: 同一ステートの confirmed ルールと比較（newKnowledgeId を渡して closed-loop を有効化）
            void checkContradiction(compResult.title, compResult.rule, compState, upsertResult.id, ai_draft, sent_reply);
          }
        }
      }

      // ── 予測スコア: 変化しなかったコンポーネントのルールをブースト ──
      // 「AIの予測どおりだった」コンポーネント → 最多適用ルールの importance +1（穴3修正: 盲目的な直近2件→apply_count順）
      // インフレ修正: 正解率ガード（isBoostEligible）を通過したルールのみブースト
      const correctComponents = learnableList.filter(c =>
        (ai_components as Record<string, string>)[c] && !learnableChangedNames.has(c),
      );
      for (const comp of correctComponents.slice(0, 2)) {
        const compState = `${conversation_state}_${comp}`;
        const { data: rules } = await supabase
          .from("ai_reply_knowledge")
          .select("id, importance, apply_count, correct_count, wrong_count")
          .eq("conversation_state", compState)
          .order("apply_count", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(2);
        for (const rule of rules ?? []) {
          if (!isBoostEligible(rule as BoostStats)) continue; // 外れ率>=40%のルールはブーストしない
          const imp = (rule.importance as number) ?? 7;
          if (imp < 9) {
            await supabase
              .from("ai_reply_knowledge")
              .update({ importance: Math.min(9, imp + 1) })
              .eq("id", rule.id);
          }
        }
      }

      // 成功時のみ diff_analyzed_at を now でマークする。コンポーネント分析でLLM失敗があった場合は
      // 3日後にバックオフして隔離する（従来の null リセットは毒薬exampleの毎日失敗ループを生むため廃止）
      if (compLlmFailed) {
        console.error(`[analyze-diffs] component diff analysis failed for example id=${id} — backing off for 3 days`);
        await backoffFailedExample(id, "コンポーネント差分分析LLM失敗");
        continue;
      }
      await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
      processed++;
      continue; // 通常の full-message analyzeDiff はスキップ
    }

    const result = await analyzeDiff(customer_message, ai_draft, sent_reply, conversation_state, "", exBrainContext);

    // AI呼び出し失敗時（Anthropic一時障害・タイムアウト等）は diff_analyzed_at を3日後にセットして
    // バックオフ隔離する（従来の null リセットは毒薬exampleの毎日失敗ループを生むため廃止）。
    if (result === null) {
      console.error(`[analyze-diffs] analyzeDiff failed for example id=${id} — backing off for 3 days`);
      await backoffFailedExample(id, "analyzeDiff失敗");
      continue;
    }

    // 従業員の直し（employeeEdit）は言い回し・文体（phrase／style）を学ばない＝構成（pattern）だけ
    const resultCat = (result.category ?? "pattern").split("=")[0].trim();
    const employeeStyleOnly = employeeEdit && (resultCat === "style" || resultCat === "phrase");
    if (employeeStyleOnly && !result.skip) console.log(JSON.stringify({ tag: "analyze-diffs:employee-style-skipped", id, category: resultCat, title: result.title ?? null }));
    if (!result.skip && result.title && result.rule && !employeeStyleOnly) {
      // principle は diff 由来ルールの「絶対ルール」昇格を防ぐため許可しない（#4）
      const ALLOWED_CATEGORIES = new Set(["pattern", "style", "phrase"]);
      const rawCategory = (result.category ?? "pattern").split("=")[0].trim();
      const safeCategory = ALLOWED_CATEGORIES.has(rawCategory) ? rawCategory : "pattern";

      // GAP-6: policy型コンテンツ（禁止/絶対/必ず等の普遍的制約）はai_reply_knowledgeでなく
      // ai_prompt_rulesへ直接保存する（pgvector=場面依存検索ではなく全会話への確実な注入のため）
      if (isPolicyContent(result.rule) && safeCategory === "pattern") {
        await supabase.from("ai_prompt_rules").upsert({
          rule_key: `DIFF-POLICY-FULL-${id}`,
          action_type: "generate_reply",
          condition_key: null,
          condition_value: null,
          rule_text: result.rule.slice(0, 500),
          reason: `analyze-diffs フルメッセージdiff ポリシー検出: ${result.title}`.slice(0, 500),
          priority: 8,
          is_active: true,
          updated_at: new Date().toISOString(),
        }, { onConflict: "rule_key" }).then(() => {
          learned++;
        }, (e) => console.error("[analyze-diffs] DIFF-POLICY-FULL upsert失敗:", e));
        await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
        processed++;
        continue; // ai_reply_knowledgeパスをスキップ
      }
      // #21: 検索クエリ（顧客メッセージ）と意味空間を揃えるため trigger_example を優先して embedding 化
      const embeddingInput = buildKnowledgeEmbeddingInput({
        trigger_example: result.trigger_example,
        rule: result.rule,
        conversation_state: conversation_state ?? "proposing",
      });
      const embedding = await generateEmbedding(embeddingInput);
      // ☆つき or 大幅修正ほど importance を上げる
      const baseImp = diffImportance(sim);
      const imp = is_starred ? Math.min(9, baseImp + 1) : baseImp;

      const upsertResult = await upsertKnowledge(supabase, {
        title: result.title,
        content: result.rule,
        category: safeCategory,
        importance: imp,
        conversation_state: conversation_state ?? "proposing",
        source_example_id: id,
        ...(embedding ? { embedding } : {}),
      });

      if (upsertResult.result === "inserted") {
        learned++;
        // スマートナレッジフロー: 新規 INSERT 時の後処理
        if (upsertResult.id) {
          // H-2: Tier 1 昇格に実績要件（correct_count >= 2）を追加。
          // 一度も正解フィードバックを得ていないナレッジはフリーパスで confirmed にしない
          const { data: freshRow2 } = await supabase
            .from("ai_reply_knowledge")
            .select("correct_count")
            .eq("id", upsertResult.id)
            .maybeSingle();
          const freshCorrect2 = (freshRow2?.correct_count as number | null) ?? 0;
          if (imp >= 9 && freshCorrect2 >= 2 && isContentClear(result.title)) {
            // GAP-7: policy型コンテンツ（禁止/絶対/必ず等）はai_prompt_rulesへ保存し、
            // ai_reply_knowledgeはhypothesisのまま維持（confirm昇格 = 二重注入になるためスキップ）
            if (isPolicyContent(result.rule)) {
              await supabase.from("ai_prompt_rules").upsert({
                rule_key: `DIFF-POLICY-${upsertResult.id}`,
                action_type: "generate_reply",
                condition_key: null,
                condition_value: null,
                rule_text: result.rule.slice(0, 500),
                reason: `analyze-diffs Tier1ポリシー検出: ${result.title}`.slice(0, 500),
                priority: 8,
                is_active: true,
                updated_at: new Date().toISOString(),
              }, { onConflict: "rule_key" }).then(() => {}, (e) => console.error("[analyze-diffs] DIFF-POLICY upsert失敗:", e));
            } else {
              // Tier 1 サイレント昇格: importance>=9 + 正解実績2件以上 + 明確なアクションキーワードを含む
              await promoteToConfirmed(upsertResult.id, "analyze_diffs_tier1", {
                title: result.title,
                content: result.rule,
                conversation_state: conversation_state ?? "proposing",
                importance: imp,
              }).catch(() => {});
            }
          } else if (judgeCount < MAX_JUDGE_PER_RUN) {
            // AUTO-JUDGE: Sonnetで品質判定（Tier1未適用・importance>=7 のみ対象）
            judgeCount++;
            const { verdict, reason: judgeReason, existingRulesText: fullExistingRules } = await autoJudgeKnowledge(upsertResult.id, result.title, result.rule, conversation_state ?? null, imp, result.trigger_example, exConversationId);
            if (verdict === "confirm") {
              // H-2: promoted_by='auto_judge' を記録して昇格
              await promoteToConfirmed(upsertResult.id, "auto_judge", {
                title: result.title,
                content: result.rule,
                conversation_state: conversation_state ?? "proposing",
                importance: imp,
              }).catch(() => {});
            } else if (verdict === "question" || verdict === "contradiction") {
              const contentPreview = result.rule.slice(0, 400);
              const phase = conversation_state ?? "不明";
              const reason = judgeReason || "内容の妥当性を確認したい";
              const draftPreview2 = (ai_draft ?? "").slice(0, 400);
              const sentPreview2 = (sent_reply ?? "").slice(0, 400);
              const angleLabel2 = getReplyAngleLabel(reply_angle);
              const questionText = verdict === "contradiction"
                ? buildRuleConflictQuestion({
                    markerPrefix: `[knowledge_id:${upsertResult.id}]`,
                    newRule: {
                      title: result.title,
                      content: contentPreview,
                      phase,
                      importance: imp,
                      applyCount: 0,
                      correctCount: 0,
                      wrongCount: 0,
                    },
                    existingRulesText: fullExistingRules ?? "",
                    conflictReason: reason,
                  })
                : `[knowledge_id:${upsertResult.id}]\n❓「${result.title.slice(0, 60)}」\n\nAI: 「${draftPreview2.slice(0, 80).replace(/\n/g, ' ')}」→ スタッフ: 「${sentPreview2.slice(0, 80).replace(/\n/g, ' ')}」\n\n[${phase}フェーズ] このルール、使う場面と使わない場面を「○○のとき〜する / △△のときは除外」の形で定義してください。\n※確認点: ${reason.slice(0, 120)}`;
              const categoryVal = verdict === "contradiction" ? "knowledge_gap" : "prompt_ambiguity";
              // dedup: 同一 knowledge_id への質問が既にあれば再起票しない（クエリ失敗時は data=null → 起票にフォールバック）
              const { data: existingFullQ } = await supabase
                .from("ai_feedback_items")
                .select("id")
                .in("status", ["pending", "answered", "applied"])
                .ilike("question", `%[knowledge_id:${upsertResult.id}]%`)
                .limit(1);
              if (!existingFullQ || existingFullQ.length === 0) {
                await insertAiQuestion({
                  question: questionText,
                  speculation: `フェーズ: ${phase} / 重要度: ${imp}`,
                  category: categoryVal,
                  evidence: `AI案:\n${ai_draft ?? ""}\n\n送信文:\n${sent_reply ?? ""}\n\nangle: ${reply_angle ?? ""}\n類似度: ${Math.round(sim * 100)}%`,
                  confidence: "medium",
                  status: "pending",
                  phase: conversation_state ?? null, // 表示用の "不明" ではなく DB には null を入れる
                  importance: imp,
                });
              }
            }
            // verdict === "skip": hypothesis のまま（stale decayか⑤昇格バッチに委ねる）
          }
          // 矛盾検知: 同一ステートの confirmed ルールと比較（newKnowledgeId を渡して closed-loop を有効化）
          void checkContradiction(result.title, result.rule, conversation_state ?? null, upsertResult.id, ai_draft, sent_reply);
        }
      } else if (upsertResult.result === "merged") {
        console.log(`[analyze-diffs] 既存ルール強化: "${result.title}"`);
        learned++;
        // merged品質チェック: importance>=8 かつ wrong_count>=1 のmergedルールに対して軽量autoJudge
        // MAX_JUDGE_PER_RUN枠とは独立した mergeJudgeCount スロット（最大2件/実行）で管理する
        // メインループの末尾で実行するためタイムガード超過時は自然にスキップされる
        if (mergeJudgeCount < 2 && upsertResult.id) {
          try {
            const { data: mergedRuleData } = await supabase
              .from("ai_reply_knowledge")
              .select("importance, wrong_count")
              .eq("id", upsertResult.id)
              .maybeSingle();
            const mergedImp = (mergedRuleData?.importance as number) ?? 0;
            const mergedWrong = (mergedRuleData?.wrong_count as number) ?? 0;
            if (mergedImp >= 8 && mergedWrong >= 1) {
              mergeJudgeCount++;
              const { verdict: mergeVerdict, reason: mergeReason } = await autoJudgeKnowledge(
                upsertResult.id, result.title, result.rule, conversation_state ?? null, mergedImp, result.trigger_example, exConversationId,
              );
              if (mergeVerdict === "question" || mergeVerdict === "contradiction") {
                // dedup: 同一 knowledge_id への質問が既にあれば再起票しない（実行またぎの重複起票を防止。クエリ失敗時は data=null → 起票にフォールバック）
                const { data: existingMergeQ } = await supabase
                  .from("ai_feedback_items")
                  .select("id")
                  .in("status", ["pending", "answered", "applied"])
                  .ilike("question", `%[knowledge_id:${upsertResult.id}]%`)
                  .limit(1);
                if (existingMergeQ && existingMergeQ.length > 0) {
                  console.log(`[analyze-diffs] merged品質チェック: 既存質問あり（knowledge_id:${upsertResult.id}）→ 起票スキップ`);
                } else {
                  await insertAiQuestion({
                    question: `[knowledge_id:${upsertResult.id}]\n🔄【強化済みルールの適用条件確認】\n\n━━ 強化されたナレッジ ━━\n「${result.title}」（フェーズ: ${conversation_state ?? "不明"}）\n内容: ${result.rule.slice(0, 400)}\n\n━━ 今回の差分（実例）━━\n■ AIが出した文\n${(ai_draft ?? "").slice(0, 400) || '（記録なし）'}\n\n■ スタッフが修正した文\n${(sent_reply ?? "").slice(0, 400) || '（修正なし・AI文をそのまま使用）'}\n\n━━ 確認が必要な理由 ━━\n${mergeReason || "既存ルールと新差分の整合性を確認してください"}\n\n❓ このルールの適用条件を教えてください\n■ このルールを使う場面：「〇〇のとき」「〇〇の後」など具体的に\n■ このルールを使わない場面：「〇〇のケースは除外」「AIXボタン〇〇で対応する場面」など\n■ ルール内容に修正が必要な場合は正しい内容を定義してください`,
                    speculation: `upsertResult=merged かつ wrong_count=${mergedWrong}件 の高重要度ルールが再強化されました（importance=${mergedImp}）。品質確認が必要です。`,
                    category: mergeVerdict === "contradiction" ? "knowledge_gap" : "prompt_ambiguity",
                    evidence: `AI案:\n${ai_draft ?? ""}\n\n送信文:\n${sent_reply ?? ""}\n\n類似度: ${Math.round(sim * 100)}%`,
                    confidence: "medium",
                    status: "pending",
                    phase: conversation_state ?? null,
                    importance: mergedImp,
                  });
                }
              }
            }
          } catch { /* merged品質チェック失敗はメイン処理を止めない */ }
        }
      } else {
        console.log(`[analyze-diffs] スキップ（重複）: "${result.title}"`);
      }

      // F02: importance>=8 かつ pattern ルールを adaptation_improvement_rules にも同期
      // LINE/AIX修正からの学習をテンプレート修正学習ルールとして両方のAIに届ける
      if ((upsertResult.result === "inserted" || upsertResult.result === "merged") && imp >= 8 && safeCategory === "pattern" && result.rule) {
        const adaptCategory = conversation_state ?? "general";
        const adaptConfidence = imp >= 9 ? 0.9 : 0.75;
        const ruleKey = result.rule.slice(0, 50).replace(/[%_\\]/g, "\\$&");
        const { data: existingAdapt } = await supabase
          .from("adaptation_improvement_rules")
          .select("id, example_count, confidence")
          .eq("category", adaptCategory)
          .ilike("rule_text", `${ruleKey}%`)
          .limit(1).maybeSingle();
        if (existingAdapt) {
          await supabase.from("adaptation_improvement_rules").update({
            example_count: (existingAdapt.example_count as number) + 1,
            confidence: Math.min(Math.max(Number(existingAdapt.confidence), adaptConfidence) + 0.02, 0.99),
            last_triggered_at: now, is_active: true,
          }).eq("id", existingAdapt.id);
        } else {
          await supabase.from("adaptation_improvement_rules").insert({
            category: adaptCategory, rule_text: result.rule,
            confidence: adaptConfidence, example_count: 1, is_active: true, last_triggered_at: now,
          });
        }
      }
    }

    await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
    processed++;
    } catch (loopErr) {
      // 個別exampleの予期しない例外はログしてスキップ（他のexampleの処理は継続する）
      const failedId = (ex as { id?: string }).id;
      console.error(`[analyze-diffs] メインループ例外 (example id=${failedId ?? "unknown"}) — スキップして続行:`, loopErr);
      // 失敗exampleは3日後にバックオフして隔離（null リセットによる毎日失敗ループを防ぐ）
      if (failedId) {
        try {
          await backoffFailedExample(failedId, "メインループ例外");
        } catch { /* バックオフ設定失敗時は診断クエリ（未学習検知）に委ねる */ }
      }
    }
  }

  // ── ⑥ AIX編集差分の第2パス: entry_source='aix_action' の修正差分を学習（2026-08追加）──
  // メインループ（line_reply）と同じ analyzeDiff で差分をナレッジ化する。
  // conversation_state には aix_action の値（property_check_result_available 等サブキー付き含む）を
  // そのまま入れ、AIX側のナレッジ取得クエリと ⑦AIX自動昇格バッチ（conversation_state 前方一致判定）の
  // 対象になるようにする。楽観的ロック・LLM失敗時の3日バックオフ隔離（backoffFailedExample）も
  // メインループと同じ規約。コンポーネント2層学習・AUTO-JUDGE は行わない（時間予算と過剰起票の抑制）。
  let aixProcessed = 0;
  let aixLearned = 0;
  for (const ex of aixExamples ?? []) {
    // メインループ（40秒）とポジティブ強化A（50秒）の間の45秒をタイムガードとする
    if (Date.now() - startTime > 45_000) {
      timedOut = true;
      console.warn(`[analyze-diffs] ⑥AIX差分: 45秒タイムガード発動 — ${aixProcessed}/${(aixExamples ?? []).length}件で打ち切り（残りは次回実行で処理）`);
      break;
    }
    // メインループと同様、1件の予期しない例外で第2パス全体を中断しない
    try {
    const { id, conversation_id: aixConversationId, customer_message, ai_draft, sent_reply, conversation_state, aix_action, is_starred } = ex as {
      id: string;
      conversation_id: string | null;
      customer_message: string;
      ai_draft: string;
      sent_reply: string;
      conversation_state: string | null;
      aix_action: string | null;
      is_starred: boolean;
    };
    // aix_action 未設定の旧レコード（entry_source バックフィル前）は conversation_state で代用
    const aixState = aix_action || conversation_state || "aix_action";

    // 楽観的ロック: 2インスタンス同時実行時の二重LLM呼び出し・重複insertを防止（メインループと同じ）
    const { data: claimAix } = await supabase
      .from("ai_reply_examples")
      .update({ diff_analyzed_at: new Date().toISOString() })
      .eq("id", id)
      .is("diff_analyzed_at", null)
      .select("id");
    if (!claimAix || claimAix.length === 0) continue;

    // 完全一致は学習不要としてマークのみ
    if ((ai_draft ?? "").trim() === (sent_reply ?? "").trim()) {
      await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
      aixProcessed++;
      continue;
    }
    // 分割送信っぽい場合（sentReplyがaiDraftの40%未満かつ類似度50%以上）はスキップ
    const aixSim = textSimilarity((ai_draft ?? "").trim(), (sent_reply ?? "").trim());
    const aixLikelySplit = (sent_reply ?? "").trim().length < (ai_draft ?? "").trim().length * 0.4 && aixSim >= 0.5;
    if (aixLikelySplit) {
      await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
      aixProcessed++;
      continue;
    }
    // グレーゾーン（sim 0.7〜0.95）かつ意味的変化なし → 言い回し差分の誤学習を防止（メインループと同じ判定）
    if (aixSim >= 0.7 && aixSim < 0.95 && !hasSemanticChange(ai_draft ?? "", sent_reply ?? "")) {
      const same = await isMeaningfullySame(ai_draft ?? "", sent_reply ?? "");
      if (same) {
        await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
        aixProcessed++;
        continue;
      }
    }

    // Brain・AIX-META コンテキスト取得（fail-open）: AIX差分でも「どの顧客状況での修正か」を
    // ルールの汎用性判断に渡す（メインループと同じ規約・従来はAIX第2パスのみ未配線だった）
    const aixBrainContext = await fetchBrainContext(aixConversationId);

    const aixResult = await analyzeDiff(
      customer_message,
      ai_draft,
      sent_reply,
      aixState,
      `\n※ これはAIXボタン「${aixActionLabel(aixState)}」（${aixState}）の生成文をスタッフが修正した差分です。このAIXアクションの生成文に特有の改善パターンを抽出してください。`,
      aixBrainContext,
    );
    // LLM失敗時は3日後にバックオフして隔離（メインループと同じ規約・null リセットによる毎日失敗ループを防ぐ）
    if (aixResult === null) {
      console.error(`[analyze-diffs] ⑥AIX差分: analyzeDiff failed for example id=${id} — backing off for 3 days`);
      await backoffFailedExample(id, "⑥AIX差分 analyzeDiff失敗");
      continue;
    }

    if (!aixResult.skip && aixResult.title && aixResult.rule) {
      const ALLOWED_CATEGORIES_AIX = new Set(["pattern", "style", "phrase"]);
      const rawCat = (aixResult.category ?? "pattern").split("=")[0].trim();
      const safeCat = ALLOWED_CATEGORIES_AIX.has(rawCat) ? rawCat : "pattern";

      // policy型（禁止/必ず等の普遍的制約）は ai_prompt_rules へ直接保存。
      // action_type はサブキーを除いたベースのAIXアクション名（既存の日次AIX分析 LEARN-AIX-* と同じ粒度）
      if (isPolicyContent(aixResult.rule) && safeCat === "pattern") {
        const baseAction = Object.keys(AIX_ACTION_QUESTION_LABELS)
          .sort((a, b) => b.length - a.length)
          .find((k) => aixState === k || aixState.startsWith(k + "_")) ?? aixState;
        // 2026-09-18 竹内「改善おねがい」: aixState は AIX アクション名とは限らず conversation_state
        //   （applying / zenryoku_support 等）が入る。そのまま action_type に保存すると**誰も取りに行かない値**
        //   になり、保存は成功して配信だけが黙って落ちる（実際に7件が届いていなかった）。
        //   表（prompt-rule-registry）に無い値は global（null）に倒し、場面は conversation_state の条件で残す。
        const aixRoute = normalizePromptRuleActionType(baseAction);
        if (aixRoute.fellBackToGlobal) {
          console.warn(JSON.stringify({
            tag: "analyze-diffs:rule-action-fallback",
            ruleKey: `DIFF-POLICY-AIX-${id}`, original: aixRoute.original,
            note: "取りに行く呼び出しが無い action_type のため generate_reply + conversation_state 条件で保存しました",
          }));
        }
        await supabase.from("ai_prompt_rules").upsert({
          rule_key: `DIFF-POLICY-AIX-${id}`,
          // 表に無い値だった時は返信生成に寄せ、元の場面は conversation_state の条件として残す
          action_type: aixRoute.fellBackToGlobal ? "generate_reply" : aixRoute.actionType,
          condition_key: aixRoute.fellBackToGlobal ? "conversation_state" : null,
          condition_value: aixRoute.fellBackToGlobal ? aixRoute.original : null,
          rule_text: aixResult.rule.slice(0, 500),
          reason: `analyze-diffs ⑥AIX差分 ポリシー検出: ${aixResult.title}`.slice(0, 500),
          priority: 8,
          is_active: true,
          updated_at: new Date().toISOString(),
        }, { onConflict: "rule_key" }).then(() => {
          aixLearned++;
          learned++;
        }, (e) => console.error("[analyze-diffs] DIFF-POLICY-AIX upsert失敗:", e));
      } else {
        // trigger_example 優先の embedding（メインループと同じ #21 方針）
        const aixEmbeddingInput = buildKnowledgeEmbeddingInput({
          trigger_example: aixResult.trigger_example,
          rule: aixResult.rule,
          conversation_state: aixState,
        });
        const aixEmbedding = await generateEmbedding(aixEmbeddingInput);
        const aixBaseImp = diffImportance(aixSim);
        const aixImp = is_starred ? Math.min(9, aixBaseImp + 1) : aixBaseImp;
        const aixUpsert = await upsertKnowledge(supabase, {
          title: aixResult.title,
          content: aixResult.rule,
          category: safeCat,
          importance: aixImp,
          conversation_state: aixState,
          source_example_id: id,
          ...(aixEmbedding ? { embedding: aixEmbedding } : {}),
        });
        if (aixUpsert.result === "inserted" || aixUpsert.result === "merged") {
          aixLearned++;
          learned++; // backfill-embeddings 起動判定（learned>0）にも反映
        }
      }
    }

    await supabase.from("ai_reply_examples").update({ diff_analyzed_at: now }).eq("id", id);
    aixProcessed++;
    } catch (aixLoopErr) {
      // 個別exampleの予期しない例外はログしてスキップ（他のexampleの処理は継続する）
      const failedAixId = (ex as { id?: string }).id;
      console.error(`[analyze-diffs] ⑥AIX差分ループ例外 (example id=${failedAixId ?? "unknown"}) — スキップして続行:`, aixLoopErr);
      // 失敗exampleは3日後にバックオフして隔離（null リセットによる毎日失敗ループを防ぐ）
      if (failedAixId) {
        try {
          await backoffFailedExample(failedAixId, "⑥AIX差分ループ例外");
        } catch { /* バックオフ設定失敗時は診断クエリ（未学習検知）に委ねる */ }
      }
    }
  }

  // ── ポジティブ強化 A: was_ai_used=true（AIそのまま送信）→ コンポーネントルールをブースト ──
  // スタッフが修正せず送信 = AI予想が正解 = 各コンポーネントのルールを強化する
  // was_ai_modified=false かつ ai_components あり のレコードが対象（最大20件）
  {
    const { data: usedExamples } = await supabase
      .from("ai_reply_examples")
      .select("id, conversation_state, ai_components, conversation_id")
      .eq("was_ai_modified", false)
      .eq("was_ai_used", true)
      .is("diff_analyzed_at", null)
      .not("ai_components", "is", null)
      .order("created_at", { ascending: false })
      .limit(20);

    for (const ue of usedExamples ?? []) {
      if (Date.now() - startTime > 50_000) {
        console.warn("[analyze-diffs] 時間制限到達、ポジティブ強化Aブロックをスキップ");
        break;
      }
      // 2026-09-27: テスト用の会話（YUMA）は学びに入れない
      if (isTestConversation(ue.conversation_id as string | null)) continue;
      const ueState = ue.conversation_state as string;
      const ueComps = ue.ai_components as Record<string, string>;
      const ueLearnList = STATE_LEARNABLE[ueState] ?? [];
      for (const comp of ueLearnList.slice(0, 3)) {
        if (!ueComps[comp]) continue;
        const compState = `${ueState}_${comp}`;
        const { data: posRules } = await supabase
          .from("ai_reply_knowledge")
          .select("id, importance, apply_count, correct_count, wrong_count")
          .eq("conversation_state", compState)
          .order("apply_count", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(2);
        for (const rule of posRules ?? []) {
          if (!isBoostEligible(rule as BoostStats)) continue; // correct_count/apply_count >= 0.5 のルールのみブースト
          const imp = (rule.importance as number) ?? 7;
          if (imp < 9) {
            await supabase.from("ai_reply_knowledge")
              .update({ importance: Math.min(9, imp + 1) }).eq("id", rule.id);
          }
        }
      }
      await supabase.from("ai_reply_examples")
        .update({ diff_analyzed_at: now }).eq("id", ue.id);
    }
  }

  // ── ポジティブ強化 D: 「未修正=正解」学習（2026-08-14追加）──
  // スタッフがAI返信を修正せずそのまま送信 = その返信は正解だったという強いシグナル。
  // ポジティブ強化A（ai_components あり限定・コンポーネントルールの importance +1）が拾わない
  // ai_components NULL の例も含め、直近7日の was_ai_modified=false 例を最大20件処理する:
  //   ① is_starred=true に更新（良い例としてプロンプト注入対象に昇格。既に☆なら維持）
  //   ② conversation_state 直付きの上位ナレッジを increment_knowledge_used_count RPC でブースト
  //      （used_count+1・last_used_at 更新 — stale decay の「90日 used_count=0 → rejected」からも守られる）
  //   ③ positive_source='no_edit_positive' を記録（出所識別子 兼 cron重複処理防止フラグ）
  // 既存の was_ai_modified=true 差分学習・ポジティブ強化A〜Cには一切影響しない（diff_analyzed_at は触らない）。
  let noEditProcessed = 0;
  let noEditBoosted = 0;
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: noEditExamples, error: noEditError } = await supabase
      .from("ai_reply_examples")
      .select("id, conversation_state, is_starred")
      .eq("was_ai_modified", false)
      .eq("was_ai_used", true)
      .eq("entry_source", "line_reply")
      .is("positive_source", null)   // 処理済みは positive_source が入るため二重処理されない
      .gte("sent_at", sevenDaysAgo)  // 直近7日のみ（古いバックログを掘り返さない）
      .order("sent_at", { ascending: false })
      .limit(20);                    // 小バッチ（タイムアウト対策）
    if (noEditError) {
      // positive_source カラム未作成（migrate-schema 未実行）等 — メイン処理は落とさない
      console.warn("[analyze-diffs] ポジティブ強化D フェッチ失敗（スキップ）:", noEditError.message);
    }
    for (const ne of noEditExamples ?? []) {
      if (Date.now() - startTime > 52_000) {
        console.warn("[analyze-diffs] 時間制限到達、ポジティブ強化Dブロックを打ち切り（残りは次回実行で処理）");
        break;
      }
      // conversation_state 直付きの上位ナレッジをブースト（コンポーネントstateではなく素のstate）
      const neState = ne.conversation_state as string | null;
      if (neState) {
        const { data: neRules } = await supabase
          .from("ai_reply_knowledge")
          .select("id, apply_count, correct_count, wrong_count")
          .eq("conversation_state", neState)
          .order("used_count", { ascending: false })
          .limit(2);
        const boostIds = (neRules ?? [])
          .filter((r) => isBoostEligible(r as BoostStats)) // 外れ率の高いルールの盲目ブースト防止
          .map((r) => r.id as string);
        if (boostIds.length > 0) {
          try {
            await supabase.rpc("increment_knowledge_used_count", { p_ids: boostIds });
            noEditBoosted += boostIds.length;
          } catch (e) {
            console.warn("[analyze-diffs] ポジティブ強化D increment_knowledge_used_count RPC失敗:", e);
          }
        }
      }
      // ☆付与 + 処理済み識別子の記録（既に☆の場合はフラグ維持のまま positive_source のみ）
      const { error: neUpdateError } = await supabase
        .from("ai_reply_examples")
        .update({
          ...(ne.is_starred ? {} : { is_starred: true }),
          positive_source: "no_edit_positive",
        })
        .eq("id", ne.id);
      if (neUpdateError) {
        console.warn("[analyze-diffs] ポジティブ強化D 更新失敗:", neUpdateError.message);
      } else {
        noEditProcessed++;
      }
    }
  } catch (e) {
    console.warn("[analyze-diffs] ポジティブ強化D失敗（メイン処理は継続）:", e);
  }

  // ── ⑤ 再生成シグナル: 同一会話で AIX を複数回生成 → 古いものを discarded に ──
  // 「気に入らなくて生成し直した」= 強い不満シグナル。生成→送信の窓（30分）を超えた 'generated' も破棄確定。
  {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { data: staleLogs } = await supabase
      .from("aix_generate_log")
      .select("id, conversation_id, action_type, generated_at")
      .eq("status", "generated")
      .lt("generated_at", twoHoursAgo)
      .order("generated_at", { ascending: true })
      .limit(500);

    // ① 2時間超えの未送信 → discarded（送信ウィンドウ30分を大幅超過）
    const staleIds = (staleLogs ?? []).map(r => r.id as string);

    // ② 2時間以内でも同一 conversation_id + action_type に複数 generated → 古いものを discarded
    const recentThreshold = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const { data: recentLogs } = await supabase
      .from("aix_generate_log")
      .select("id, conversation_id, action_type, generated_at")
      .eq("status", "generated")
      .gte("generated_at", recentThreshold)
      .order("generated_at", { ascending: true })
      .limit(500);

    const regenMap = new Map<string, Array<{ id: string }>>();
    for (const row of recentLogs ?? []) {
      const key = `${(row.conversation_id as string | null) ?? "null"}::${row.action_type as string}`;
      const arr = regenMap.get(key) ?? [];
      arr.push({ id: row.id as string });
      regenMap.set(key, arr);
    }
    const regenDiscardIds: string[] = [];
    for (const [, rows] of regenMap) {
      if (rows.length >= 2) {
        // 最新1件を残して古いものを全て discarded に
        regenDiscardIds.push(...rows.slice(0, -1).map(r => r.id));
      }
    }

    const allDiscardIds = [...new Set([...staleIds, ...regenDiscardIds])];
    if (allDiscardIds.length > 0) {
      // 500件超えは分割して更新（Supabase .in() の上限対策）
      for (let i = 0; i < allDiscardIds.length; i += 100) {
        try {
          await supabase.from("aix_generate_log")
            .update({ status: "discarded" })
            .in("id", allDiscardIds.slice(i, i + 100));
        } catch { /* ignore - discarded更新失敗はメイン処理を止めない */ }
      }
    }
  }

  // ── 回帰センチネルの結果を回収（反復削除フレーズ検知数・ナレッジ降格数）──
  const sentinel = await sentinelPromise;

  // 学習済みナレッジのembeddingを即座にバックフィル
  if (learned > 0) {
    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
      ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");
    void fetch(`${baseUrl}/api/backfill-embeddings`, {
      method: "POST",
      headers: cronSecret ? { Authorization: `Bearer ${cronSecret}` } : {},
    }).catch(() => {});
  }

  // ── 申込到達会話の自動学習トリガー（fire-and-forget・中身は triggerApplyingLearn の1か所）──
  // analyze-diffs は日次cronで複数回走るため、申込到達の翌cron実行時に自動学習される。
  await triggerApplyingLearn(cronSecret, 0);

  // ── ⑧ AIX日次パターン集約 → ai_prompt_rules + ai_feedback_items ──
  // 旧 aix-analyze-diffs cron（廃止 2026-08-20）が担っていた「actionType横断・24時間集約パターン検出」を統合。
  // ⑥が個別差分を ai_reply_knowledge に学習するのに対し、⑧は集約パターンを ai_prompt_rules に書く（補完関係）。
  // analyze-diffs は1日4回起動するため dateKey ガードで1日1回のみ実行する。
  let aixDailyPatterns = 0;
  let aixDailyFeedback = 0;
  try {
    const aixDateKey = new Date().toISOString().slice(0, 10).replace(/-/g, "");
    const { count: existingDailyCount } = await supabase
      .from("ai_prompt_rules")
      .select("id", { count: "exact", head: true })
      .like("rule_key", `LEARN-AIX-daily-%-${aixDateKey}-%`);
    // 2026-09-14: 「今日はもう実行した」の印がルールを保存できた日しか付かず、パターンが無い日は1日4回とも
    //   11アクション分を Haiku で分析し直していた → 実行し終えたら llm_job_attempts に日付の印を付ける
    const AIX_DAILY_JOB = "analyze-diffs:aix-daily";
    const aixDailyDone = (await loadBlockedItems(AIX_DAILY_JOB, [aixDateKey])).has(aixDateKey);
    if ((existingDailyCount ?? 0) === 0 && !aixDailyDone) {
      const aix24hAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const AIX_DAILY_ACTIONS = [
        "property_recommendation","property_send","viewing_invite","meeting_place",
        "application_push","condition_hearing","estimate_sheet","property_check_result",
        "greeting_viewing","followup_revive","acknowledge_check",
      ];
      for (const actionType of AIX_DAILY_ACTIONS) {
        const { data: dailyExamples } = await supabase
          .from("ai_reply_examples")
          .select("customer_message, ai_draft, sent_reply")
          .eq("entry_source", "aix_action")
          .eq("aix_action", actionType)
          .eq("was_ai_modified", true)
          .gte("created_at", aix24hAgo)
          .not("ai_draft", "is", null)
          .not("sent_reply", "is", null)
          .order("created_at", { ascending: false })
          .limit(10);
        if (!dailyExamples || dailyExamples.length < 2) continue;
        const exText = dailyExamples.map((ex, i) =>
          `【編集例${i + 1}】\n顧客: ${(ex.customer_message as string | null)?.slice(0, 100) ?? "不明"}\nAI生成:\n${(ex.ai_draft as string | null)?.slice(0, 250) ?? ""}\n\nスタッフ送信:\n${(ex.sent_reply as string | null)?.slice(0, 250) ?? ""}`
        ).join("\n\n---\n\n");
        const aixRes = await client.messages.create({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 400,
          system: `LINE賃貸営業AIの品質監視エージェント。AIXボタン「${actionType}」の編集パターンを分析し、明確に繰り返している問題だけをルール化。1回のみの修正や文体の好みはルール化しない。`,
          messages: [{ role: "user", content: `「${actionType}」の本日の編集例:\n\n${exText}\n\n繰り返しパターンがあれば最大2個のルールをJSONで返してください。パターンがなければ空配列。\n形式: [{"rule":"ルール文（日本語・具体的）","severity":"high|medium"}]` }],
        });
        const aixRawText = aixRes.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text ?? "";
        const aixMatch = aixRawText.match(/\[\s*[\s\S]*?\]/);
        if (!aixMatch) continue;
        let aixRules: { rule: string; severity: string }[] = [];
        try { aixRules = JSON.parse(aixMatch[0]); } catch { continue; }
        if (!Array.isArray(aixRules) || aixRules.length === 0) continue;
        const highRules = aixRules.filter(r => r.severity === "high");
        for (let i = 0; i < highRules.length; i++) {
          const ruleKey = `LEARN-AIX-daily-${actionType}-${aixDateKey}-${i + 1}`;
          await supabase.from("ai_prompt_rules").upsert({
            rule_key: ruleKey,
            rule_text: highRules[i].rule,
            action_type: actionType,
            priority: 6,
            is_active: true,
            is_permanent: false,
            reason: `日次AIX集約分析（${aixDateKey}）: high severity pattern`,
          }, { onConflict: "rule_key", ignoreDuplicates: true });
          aixDailyPatterns++;
        }
        if (dailyExamples.length >= 3 && aixDailyFeedback < 3) {
          const { count: discardCount } = await supabase
            .from("aix_generate_log")
            .select("id", { count: "exact", head: true })
            .eq("action_type", actionType)
            .eq("status", "discarded")
            .gte("created_at", aix24hAgo);
          const { data: existingQ } = await supabase
            .from("ai_feedback_items")
            .select("id")
            .eq("entry_source", "aix_action")
            .eq("aix_action", actionType)
            .gte("created_at", aix24hAgo)
            .limit(1);
          if (!existingQ || existingQ.length === 0) {
            const isBoundary = (discardCount ?? 0) >= 2;
            await supabase.from("ai_feedback_items").insert({
              question: isBoundary
                ? `【線引き質問】AIX「${actionType}」の生成文がスタッフに送信されませんでした（${discardCount}件破棄）。このアクションをいつ使うべきか教えてください。\n[aix_boundary_action:${actionType}]`
                : `【AIX日次集約分析】「${actionType}」で本日${dailyExamples.length}件の編集が発生しました。スタッフが繰り返し修正しているポイントを教えてください。`,
              speculation: "AI生成テキストにパターン的な問題がある可能性",
              category: isBoundary ? "aix_boundary" : "aix_pattern",
              confidence: 0.7,
              entry_source: "aix_action",
              aix_action: actionType,
              status: "pending",
            });
            aixDailyFeedback++;
          }
        }
      }
      // 最後まで回った日だけ印（途中の例外なら同じ日の次の起動でやり直す）
      await markAttemptDone(AIX_DAILY_JOB, aixDateKey);
    }
  } catch (e) {
    console.error("[analyze-diffs] ⑧AIX日次集約エラー:", e);
  }

  // ── cron失敗の可視化: 直近24時間に ok=null（未完了 = タイムアウト/クラッシュ）の実行記録があれば通知 ──
  let cronWarning = "";
  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    let staleQuery = supabase
      .from("cron_run_logs")
      .select("id")
      .eq("cron_name", "analyze-diffs")
      .is("ok", null)
      .gte("started_at", dayAgo);
    if (runLogId) staleQuery = staleQuery.neq("id", runLogId); // 実行中の今回レコードは除外
    const { data: staleRuns } = await staleQuery.limit(10);
    if (staleRuns && staleRuns.length > 0) {
      cronWarning = `⚠️ 直近24時間に未完了（ok=null）のcron実行が${staleRuns.length}件あります（タイムアウトの可能性）`;
    }
  } catch { /* ignore - 可視化失敗はメイン処理を止めない */ }

  // ── embedding sweep: importance>=7 で embedding=NULL のルールを自動補完（最大30件/run）──
  // analyze-diffs でルール生成時に embedding 生成が失敗すると NULL が残り、
  // match_reply_knowledge の WHERE embedding IS NOT NULL で除外されてRAGで使われない。
  // このsweepで毎run補完し、新規追加ルールが自動的にRAG検索対象になるようにする。
  let embeddingSwept = 0;
  try {
    if (process.env.OPENAI_API_KEY) {
      const { data: nullEmbRows } = await supabase
        .from("ai_reply_knowledge")
        .select("id, content, conversation_state")
        .is("embedding", null)
        .gte("importance", 7)
        .neq("hypothesis_status", "rejected")
        .limit(30);
      for (const row of nullEmbRows ?? []) {
        const input = buildKnowledgeEmbeddingInput({
          content: (row as { content?: string }).content ?? undefined,
          conversation_state: (row as { conversation_state?: string }).conversation_state ?? undefined,
        });
        if (!input) continue;
        const emb = await generateEmbedding(input);
        if (!emb) continue;
        await supabase.from("ai_reply_knowledge").update({ embedding: emb }).eq("id", (row as { id: string }).id);
        embeddingSwept++;
      }
      if (embeddingSwept > 0) console.log(`[analyze-diffs] embedding sweep: ${embeddingSwept}件補完`);
    }
  } catch (e) {
    console.warn("[analyze-diffs] embedding sweep 失敗（メイン処理には影響なし）:", e instanceof Error ? e.message : e);
  }

  await finishCronLog(runLogId, true, { processed, learned, aixProcessed, aixLearned, demotedConfirmed, promoted, promotedSilent, promotionAsked, promotedAix, noEditProcessed, noEditBoosted, timedOut, aixDailyPatterns, aixDailyFeedback, sentinelDetected: sentinel.detected, sentinelDemoted: sentinel.demoted, embeddingSwept, ...(cronWarning ? { cronWarning } : {}) });
  return NextResponse.json({
    ok: true, processed, learned, aixProcessed, aixLearned, demotedConfirmed, promoted, promotedSilent, promotionAsked, promotedAix, noEditProcessed, noEditBoosted, timedOut, aixDailyPatterns, aixDailyFeedback,
    sentinelDetected: sentinel.detected, sentinelDemoted: sentinel.demoted,
    embeddingSwept,
    ...(cronWarning ? { cronWarning } : {}),
    message: `${processed}件処理・${learned}件学習・AIX差分${aixProcessed}件処理（${aixLearned}件学習）・confirmed差し戻し${demotedConfirmed}件・confirmed昇格${promoted}件（Tier1サイレント）・AIX昇格${promotedAix}件・昇格承認起票${promotionAsked}件・未修正正解${noEditProcessed}件☆付与（ナレッジ${noEditBoosted}件ブースト）・AIX日次集約${aixDailyPatterns}件ルール化（フィードバック${aixDailyFeedback}件起票）・反復削除フレーズ${sentinel.detected}件検知（${sentinel.demoted}件降格）・embedding補完${embeddingSwept}件${timedOut ? "・⏱タイムガードで打ち切り" : ""}${cronWarning ? ` / ${cronWarning}` : ""}`,
  });
  } catch (e) {
    console.error("[analyze-diffs]", e);
    await finishCronLog(runLogId, false, undefined, e instanceof Error ? e.message : String(e));
    return NextResponse.json({ ok: false, error: "internal error" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  // Vercel Cron からの呼び出しを CRON_SECRET で認証（#15）
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (!cronSecret || authHeader !== "Bearer " + cronSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }
  return POST(req);
}
