import { NextRequest, NextResponse, after } from "next/server";
import { screeningAdminSupabaseKey } from "@/app/lib/supabase-server-key";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/app/lib/supabase-server";
import { calendarDonePatch } from "@/app/lib/calendar-done-at";
// 2026-09-29 API 費用の調査: 送信後の学習（Sonnet 165回・Haiku 206回／7日）が llm_usage_logs で名前なしだった → 名札だけ付ける
import { sumoraLlmMarks } from "@/app/lib/llm-usage-recorder";
import { upsertKnowledge, generateEmbedding, buildKnowledgeEmbeddingInput } from "@/app/lib/knowledge-utils";
import { learnFromModifiedExample } from "@/app/lib/auto-knowledge";
// 2026-09-09 Fable5 みく事例: 送信文の姿勢フラグ（締め種別・復唱率・温度）。route.ts tpo_debug.stance_draft と同じ関数群（deriveCloserSignals / evalConditionEcho）
import { computeStanceLite } from "@/app/lib/reply-context";
// 2026-09-11 データ衛生: 生成失敗文・テスト送信を正解例・学習材料にしない（読む側と書く側で同じ関数）
import { isUsableExampleText, isUsableAiDraft, isGenerationFailureText } from "@/app/lib/example-hygiene";
// 2026-09-27 竹内: テスト用の会話（YUMA）は手本・学習に入れない（一覧は test-conversations.ts の1か所）
import { isTestConversation } from "@/app/lib/test-conversations";
import { loadSwitchStageCtx, enterSwitchStage } from "@/app/lib/switch-stage"; // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）
import { sanitizeExampleFields } from "@/app/lib/example-pii-guard";
import { sanitizeJsonForDb } from "@/app/lib/db-json-sanitize";
import { clipChars, exampleDbGuardOn } from "@/app/lib/example-db-guard";
import { pickServerTpoDebug, tpoDebugFallbackEnabled, pickAixBrainSnapshot, aixExampleBrainSnapshotEnabled, type AixBrainSnapshot } from "@/app/lib/tpo-debug-fallback";
import { ragIntakeExcludeReason, ragIntakeGuardEnabled, inApplyWindow, POST_APPLY_TEXT_RE, RAG_EXCLUDED_ENTRY_SOURCE } from "@/app/lib/rag-garbage";

// Vercel Functions のタイムアウト上限（秒）— Haiku分析チェーン×3に余裕を持たせる
export const maxDuration = 60;

// 精密評価窓（knowledge_apply_log を遡って評価する時間幅）
// 夜間問い合わせ→翌日返信のケースで評価が粗くならないよう 6h → 24h に拡大
const PRECISE_WINDOW_MS = 24 * 60 * 60 * 1000;

// conversationState → phrase_dictionary カテゴリ（新5段階 + 旧ステート + AIXステート）
const STATE_TO_PHRASE_CATEGORY: Record<string, string> = {
  // 新5段階
  first_reply:            "hearing_start",
  hearing:                "hearing_followup",
  proposing:              "property_recommendation",
  applying:               "application_push",
  closed_won:             "application_push",
  // 旧ステート（後方互換）
  condition_hearing:      "hearing_followup",
  property_search:        "property_search_start",
  property_recommendation:"property_recommendation",
  viewing:                "viewing_invite",
  estimate_request:       "estimate_send",
  availability_check:     "availability_check",
  application:            "application_push",
  // ④ AIXアクション固有ステート（AixModal の ACTION_TO_STATE と一致）
  estimate_sheet:         "estimate_send",
  property_send:          "property_search_start",
  viewing_invite:         "viewing_invite",
  application_push:       "application_push",
  property_check_result:  "property_recommendation",
  meeting_place:          "viewing_invite",
  acknowledge_check:      "hearing_followup",
  followup_revive:        "hearing_followup",
  // T02: AIXサブパターン（property_check_result サブモード）
  property_check_result_available:        "property_recommendation",
  property_check_result_unavailable:      "property_recommendation",
  property_check_result_alternative:      "property_recommendation",
  property_check_result_vacate_date:      "property_recommendation",
  property_check_result_mgmt_guarantor:   "property_recommendation",
  property_check_result_mgmt_move_in:     "property_recommendation",
  property_check_result_mgmt_initial_cost:"property_recommendation",
  property_check_result_mgmt_parking:     "property_recommendation",
  property_check_result_mgmt_pet:         "property_recommendation",
  // T02: AIXサブパターン（application_push サブモード）
  application_push_push:          "application_push",
  application_push_confirm:       "application_push",
  application_push_docs_request:  "application_push",
  // T02: AIXサブパターン（property_send サブモード）
  property_send_new_arrival:  "property_search_start",
  property_send_widen:        "property_search_start",
  // T02: その他AIXサブパターン
  greeting_viewing:   "viewing_invite",
};

const VALID_STATES = [
  // 新5段階ステート
  "first_reply", "hearing", "proposing", "applying", "closed_won",
  // 旧ステート（後方互換）
  "condition_hearing", "property_search", "property_recommendation",
  "viewing", "estimate_request", "availability_check",
  "application", "screening", "contract",
];

// 旧ステートを新5段階に正規化して保存する（一貫性確保）
const STATE_NORMALIZE: Record<string, string> = {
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

// ─── コンポーネント変化タイプ判定（パターン変化 vs 文字変化）──────────────────
// probe(先頭15文字)が見つからない = 変化あり。さらにどう変わったかを分類:
//   phrase   = 構成は同じ・言い回しが変わった（中間/末尾プローブが sent_reply に存在）
//   structure = コンポーネントごと省略・大幅再構成（全プローブが不在）
function detectComponentChangeType(compNorm: string, sentNorm: string): "phrase" | "structure" {
  if (compNorm.length < 20) return "phrase"; // 短すぎると判定不能 → phrase扱い
  const len = compNorm.length;
  const probes = [
    compNorm.slice(0, 10),
    compNorm.slice(Math.floor(len / 2) - 5, Math.floor(len / 2) + 5),
    compNorm.slice(-10),
  ].filter(p => p.length >= 6);
  const foundCount = probes.filter(p => sentNorm.includes(p)).length;
  // 1つでもプローブが見つかれば「一部残存 = 文字変化」、全不在なら「構成変化」
  return foundCount >= 1 ? "phrase" : "structure";
}

// ─── テキスト類似度（AI文案と送信文を比較してwasAiUsedを判定）─────────────────
// LCS Dice係数（analyze-diffsと統一）— 旧グリーディーマッチは j がループをまたいで不正確だった
function textSimilarity(a: string, b: string): number {
  const s1 = a.replace(/\s+/g, "");
  const s2 = b.replace(/\s+/g, "");
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  const la = [...s1], lb = [...s2];
  const m = la.length, n = lb.length;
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
  return (2 * lcs) / (m + n);
}

// ─── Claudeモデル共通ヘルパー ────────────────────────────────────────────────
async function callClaude(model: string, prompt: string, maxTokens = 1024): Promise<string> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.replace(/\s/g, "");
  if (!apiKey) return "";
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        ...sumoraLlmMarks("reply_example_learn"),
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        ...(model.includes("haiku") ? {} : { thinking: { type: "disabled" } }),
        messages: [{ role: "user", content: prompt }],
      }),
    });
    if (!res.ok) return "";
    const data = await res.json() as { content?: Array<{ type: string; text?: string }> };
    return data.content?.find((b): b is typeof b & { text: string } => b.type === "text")?.text?.trim() || "";
  } catch {
    return "";
  }
}

const callHaiku = (prompt: string, maxTokens = 1024) => callClaude("claude-haiku-4-5-20251001", prompt, maxTokens);
const callSonnet = (prompt: string, maxTokens = 1024) => callClaude("claude-sonnet-5", prompt, maxTokens);

// ─── ④ state 自動判定 ────────────────────────────────────────────────────────
async function autoClassifyState(customerMessage: string, sentReply: string): Promise<string> {
  const text = await callHaiku(`以下のLINE賃貸営業のやりとりから会話フェーズを判定してください。

【お客様のメッセージ】
${customerMessage}

【スタッフの返信】
${sentReply}

フェーズ定義：
・first_reply = 初回問い合わせへの返信
・condition_hearing = 条件ヒアリング中
・property_search = 物件を探している・提案前
・property_recommendation = 物件を提案・オススメしている
・viewing = 内覧の調整・案内
・estimate_request = 見積もり・初期費用の説明
・availability_check = 空室確認・募集状況の確認
・application = 申込の促し・手続き
・screening = 審査中
・contract = 契約手続き
・closed_won = 成約済み

JSONのみ返答: {"state": "viewing"}`, 100);

  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return "first_reply";
    const { state } = JSON.parse(match[0]) as { state: string };
    return VALID_STATES.includes(state) ? state : "first_reply";
  } catch {
    return "first_reply";
  }
}

// ─── ① パターン・スタイル・フレーズ・原則を抽出 → ai_reply_knowledge ───────
// isStarred=true の場合: importance +1〜2 上乗せ（☆はより重要な学習シグナル）
async function analyzeAndSaveKnowledge(
  exampleId: string,
  conversationState: string,
  customerMessage: string,
  sentReply: string,
  isStarred = false
) {
  const text = await callSonnet(`以下のLINE賃貸営業のやりとりから、次回即使えるルールを抽出してください。

【お客様のメッセージ】
${customerMessage}

【スモラスタッフの返信】
${sentReply}

JSONのみで返答（説明不要）：

{
  "situation": "状況を一言（例：条件ヒアリング完了・物件満室お詫び・内覧日程確認）",
  "pattern": "次回この状況でどう返すか（具体的なルール・文章構造）例：「〇〇さんお世話になっております！！〜の件、〜させて頂きます！！」の形で開始し本日中など期限を添える",
  "key_phrases": ["そのまま使える完全な一文（20文字以上・お客様名は全て〇〇さんに置換・途中で切れた断片フレーズは不可）"]
}

注意: key_phrasesは完全な文のみ。「かしこまりました！！」「はい！！」などの短い断片・名前の断片は含めない。
重要: お客様が「審査まで進めたい」「早く手続きしたい」「値引きしてほしい」等の特殊な条件を自ら述べている場合、その条件に応答したフレーズは汎用フレーズとして抽出しない（key_phrasesは空配列にする）。`);

  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return;
    const analysis = JSON.parse(match[0]) as {
      situation: string;
      pattern: string;
      key_phrases: string[];
    };

    // ☆の場合: importance を1上乗せ（pattern/phraseは最大8・principleと区別）
    const boost = isStarred ? 1 : 0;
    const entries = [
      // pattern: 具体的な返し方ルール（20文字未満は除外）
      ...(analysis.pattern && analysis.pattern.length >= 20
        ? [{ category: "pattern" as const, title: analysis.situation, content: analysis.pattern, importance: 7 + boost }]
        : []),
      // phrase: 完全な一文のみ（20文字未満・〇〇さん以外の実名は除外）
      ...(Array.isArray(analysis.key_phrases) ? analysis.key_phrases : [])
        .filter((phrase) => typeof phrase === "string" && phrase.length >= 20)
        .map((phrase) => ({
          category: "phrase" as const, title: "フレーズ", content: phrase, importance: 7 + boost,
        })),
    ];

    // 改善①: insert直書き → upsertKnowledge（embedding付与・類似ルールマージ・重複排除）
    // pattern は検索クエリ（顧客メッセージ）と意味空間を揃えるため trigger_example を embedding 化、
    // phrase は各フレーズごとに content を embedding 化（同一embedding同士の誤マージ防止）
    for (const entry of entries) {
      const embInput = entry.category === "pattern"
        ? buildKnowledgeEmbeddingInput({ trigger_example: customerMessage, conversation_state: conversationState || undefined })
        : buildKnowledgeEmbeddingInput({ content: entry.content, conversation_state: conversationState || undefined });
      const embedding = embInput ? await generateEmbedding(embInput) : null;
      await upsertKnowledge(supabase, {
        title: entry.title,
        content: entry.content,
        category: entry.category,
        importance: entry.importance,
        ...(conversationState ? { conversation_state: conversationState } : {}),
        source_example_id: exampleId,
        ...(embedding ? { embedding } : {}),
      }).catch((e) => console.error("analyzeAndSaveKnowledge upsert error:", e));
    }
  } catch (e) {
    console.error("analyzeAndSaveKnowledge error:", e);
  }
}

// ─── 中3: 負のフィードバック — 注入されたのに送信文から消されたフレーズの importance を減衰 ───
// generate-reply が knowledge_apply_log に記録した「この会話に注入されたナレッジ」の直近1時間分を取得し、
// aiDraft には含まれるが sentReply には残らなかった content（部分文字列マッチ）を特定して
// decay_knowledge_importance RPC で importance を -1 する（最小1で下げ止め）。
// 対象は category IN ('phrase', 'pattern') のみ（principle 等のルール系は下げない）。
async function decayRemovedKnowledge(conversationId: string, aiDraft: string, sentReply: string): Promise<void> {
  try {
    // 夜間問い合わせ→翌日返信のケースを取りこぼさないよう 6h → 24h に拡張
    const windowStart = new Date(Date.now() - PRECISE_WINDOW_MS).toISOString();
    const { data: logs } = await supabase
      .from("knowledge_apply_log")
      .select("knowledge_id, ai_reply_knowledge(id, category, content)")
      .eq("conversation_id", conversationId)
      .gte("applied_at", windowStart)
      .limit(100);
    if (!logs || logs.length === 0) return;

    type KnowledgeRef = { id: string; category: string; content: string };
    const draftNorm = aiDraft.replace(/\s+/g, "");
    const sentNorm = sentReply.replace(/\s+/g, "");
    const decayIds = new Set<string>();
    for (const row of logs as Array<{ knowledge_id: string; ai_reply_knowledge: KnowledgeRef | KnowledgeRef[] | null }>) {
      const k = Array.isArray(row.ai_reply_knowledge) ? row.ai_reply_knowledge[0] : row.ai_reply_knowledge;
      if (!k || !k.content) continue;
      if (k.category !== "phrase" && k.category !== "pattern") continue;
      const contentNorm = k.content.replace(/\s+/g, "");
      if (contentNorm.length < 10) continue; // 短すぎる断片は誤マッチ源になるため除外
      if (draftNorm.includes(contentNorm) && !sentNorm.includes(contentNorm)) {
        decayIds.add(k.id);
      }
    }
    if (decayIds.size === 0) return;
    await supabase.rpc("decay_knowledge_importance", { p_ids: [...decayIds] });
  } catch (e) {
    console.warn("[save-reply-example] decayRemovedKnowledge failed:", e);
  }
}

// RLHF精密化: 注入されたナレッジを個別評価して correct/wrong を付ける
// phrase/pattern は aiDraft に含まれ sentReply に残っているか否かで判定。
// それ以外（rule/principle等）は overallSim >= 0.65 を基準にする。
// ナレッジログが取れない場合は従来の confirm_knowledge_feedback にフォールバック。
async function preciseKnowledgeFeedback(
  conversationId: string,
  source: "generate_reply" | "aix_action",
  aiDraft: string,
  sentReply: string,
  overallSim: number
): Promise<void> {
  try {
    // 夜間問い合わせ→翌日返信のケースを取りこぼさないよう 6h → 24h に拡張
    const windowStart = new Date(Date.now() - PRECISE_WINDOW_MS).toISOString();
    type LogRow = {
      knowledge_id: string;
      ai_reply_knowledge:
        | { id: string; category: string; content: string }
        | { id: string; category: string; content: string }[]
        | null;
    };
    const { data: logs } = await supabase
      .from("knowledge_apply_log")
      .select("knowledge_id, ai_reply_knowledge(id, category, content)")
      .eq("conversation_id", conversationId)
      .eq("result", "pending")
      .eq("source", source)
      .gte("applied_at", windowStart)
      .limit(60);

    if (!logs || logs.length === 0) {
      const fb = overallSim >= 0.65 ? "correct" : "wrong";
      await supabase.rpc("confirm_knowledge_feedback", { p_conversation_id: conversationId, p_result: fb, p_source: source });
      return;
    }

    const draftNorm = aiDraft.replace(/\s+/g, "");
    const sentNorm  = sentReply.replace(/\s+/g, "");
    const correctIds: string[] = [];
    const wrongIds:   string[] = [];

    for (const row of logs as LogRow[]) {
      const k = Array.isArray(row.ai_reply_knowledge) ? row.ai_reply_knowledge[0] : row.ai_reply_knowledge;
      const contentNorm = (k?.content ?? "").replace(/\s+/g, "");
      const isContentMatchable =
        (k?.category === "phrase" || k?.category === "pattern") && contentNorm.length >= 15;

      if (isContentMatchable && draftNorm.includes(contentNorm)) {
        (sentNorm.includes(contentNorm) ? correctIds : wrongIds).push(row.knowledge_id);
      } else {
        (overallSim >= 0.65 ? correctIds : wrongIds).push(row.knowledge_id);
      }
    }

    if (correctIds.length > 0 || wrongIds.length > 0) {
      // ① ペア単位RPC: (knowledge_id × conversation_id) で更新（別会話の pending ログ巻き込み防止）
      const toPairs = (ids: string[]) => ids.map((kid) => ({ knowledge_id: kid, conversation_id: conversationId }));
      await supabase.rpc("update_knowledge_feedback_by_pairs", {
        p_correct_pairs: correctIds.length > 0 ? toPairs(correctIds) : null,
        p_wrong_pairs:   wrongIds.length   > 0 ? toPairs(wrongIds)   : null,
        p_feedback_source: "text_retention",
      });
    }
  } catch (e) {
    console.warn("[save-reply-example] preciseKnowledgeFeedback fallback:", e);
    const fb = overallSim >= 0.65 ? "correct" : "wrong";
    try {
      await supabase.rpc("confirm_knowledge_feedback", { p_conversation_id: conversationId, p_result: fb, p_source: source });
    } catch {
      // フォールバックRPCの失敗は握りつぶす（保存処理を止めない）
    }
  }
}

// ─── AIXズレ自動検出（was_ai_modified=true の修正内容からズレの種類を判定）──────
// 1. date_mismatch:   AI文に「X月Y日」があり、送信文にAI文にない日付が登場（日付を直された）
// 2. time_mismatch:   AI文に「HH:MM」があり、送信文にAI文にない時刻が登場（時刻を直された）
// 3. number_mismatch: 日付・時刻以外の数値（金額・部屋番号等）が双方向で入れ替わった
// 4. large_rewrite:   文章の類似度 < 0.5（大幅書き換え）
type AlignmentDiffType = "date_mismatch" | "time_mismatch" | "number_mismatch" | "large_rewrite";

const ALIGNMENT_DIFF_LABEL: Record<AlignmentDiffType, string> = {
  date_mismatch:   "日付のズレ",
  time_mismatch:   "時刻のズレ",
  number_mismatch: "数値のズレ",
  large_rewrite:   "大幅書き換え",
};

// aixType（conversationState / AIXステート）→ 人間が読めるAIXボタン・フェーズ名
// TemplateModal.tsx の AIX_ACTION_LABELS と同一定義（改善案タブのズレ検出カード表示用）
const AIX_ACTION_LABELS: Record<string, string> = {
  // 新5段階フェーズ
  first_reply:  "初回返信フェーズ",
  hearing:      "ヒアリングフェーズ",
  proposing:    "物件提案中フェーズ",
  applying:     "申込フェーズ",
  closed_won:   "成約済みフェーズ",
  // 旧ステート（後方互換）
  condition_hearing:  "お部屋探し条件ヒアリング",
  property_search:    "物件検索中",
  viewing:            "内覧調整",
  estimate_request:   "見積もり説明",
  availability_check: "空室確認",
  application:        "申込手続き",
  screening:          "審査中",
  contract:           "契約手続き",
  // AIXボタン（AixModal の title と一致させる）
  property_send:          "物件ピックアップした",
  property_recommendation:"物件オススメ（1件特にオススメする）",
  property_check_result:  "物件確認した",
  estimate_sheet:         "見積書送る",
  viewing_invite:         "内覧へ！",
  application_push:       "申込へ！",
  meeting_place:          "待ち合わせ",
  acknowledge_check:      "確認します",
  followup_revive:        "追客する",
  greeting_viewing:       "内覧後の挨拶",
  // 2026-09-12 竹内（あや事例）: テンプレ文（AI不使用）なのでフレーズ辞書（STATE_TO_PHRASE_CATEGORY）には入れない
  cost_explain:           "初期費用を説明",
  cost_breakdown:         "初期費用について",
  // 2026-09-15 竹内（H 事例）: 電話をかける（テンプレ文）／電話終了後（電話でお話しした内容のまとめ）
  phone_call:             "電話をかける",
  phone_followup:         "電話終了後",
  // 2026-09-15 竹内（YUYA 事例）: 保証会社について（固定文面／会話を合わせる）
  guarantor_info:         "保証会社について",
  // T02サブパターン（property_check_result）
  property_check_result_available:         "物件確認した（募集中）",
  property_check_result_unavailable:       "物件確認した（満室）",
  property_check_result_alternative:       "物件確認した（代替提案）",
  property_check_result_vacate_date:       "物件確認した（退去予定日）",
  property_check_result_mgmt_guarantor:    "物件確認した（保証人）",
  property_check_result_mgmt_move_in:      "物件確認した（入居日）",
  property_check_result_mgmt_initial_cost: "物件確認した（初期費用）",
  property_check_result_mgmt_parking:      "物件確認した（駐車場）",
  property_check_result_mgmt_pet:          "物件確認した（ペット）",
  // T02サブパターン（application_push / property_send）
  application_push_push:         "申込へ！（後押し）",
  application_push_confirm:      "申込へ！（意思確認）",
  application_push_docs_request: "申込へ！（書類依頼）",
  property_send_new_arrival:     "物件ピックアップした（新着）",
  property_send_widen:           "物件ピックアップした（条件拡大）",
};

function detectAlignmentMismatch(aiDraft: string, sentReply: string, sim: number): AlignmentDiffType | null {
  const setOf = (text: string, re: RegExp) => new Set(text.match(re) ?? []);
  const hasNotIn = (a: Set<string>, b: Set<string>) => [...a].some((x) => !b.has(x));

  // 1. 日付のズレ: 送信文にAI文にない日付がある（= スタッフが日付を修正した）
  const dateRe = /\d{1,2}月\d{1,2}日/g;
  const aiDates = setOf(aiDraft, dateRe);
  const sentDates = setOf(sentReply, dateRe);
  if (aiDates.size > 0 && hasNotIn(sentDates, aiDates)) return "date_mismatch";

  // 2. 時刻のズレ: 送信文にAI文にない時刻がある
  const timeRe = /\d{1,2}:\d{2}/g;
  const aiTimes = setOf(aiDraft, timeRe);
  const sentTimes = setOf(sentReply, timeRe);
  if (aiTimes.size > 0 && hasNotIn(sentTimes, aiTimes)) return "time_mismatch";

  // 3. 数値のズレ: 日付・時刻を除いた2桁以上の数値が双方向で入れ替わった（金額・部屋番号等）
  const stripDateTime = (t: string) => t.replace(dateRe, "").replace(timeRe, "");
  const numRe = /\d{2,}(?:,\d{3})*/g;
  const normNums = (t: string) => new Set((stripDateTime(t).match(numRe) ?? []).map((n) => n.replace(/,/g, "")));
  const aiNums = normNums(aiDraft);
  const sentNums = normNums(sentReply);
  if (aiNums.size > 0 && sentNums.size > 0 && hasNotIn(sentNums, aiNums) && hasNotIn(aiNums, sentNums)) {
    return "number_mismatch";
  }

  // 4. 大幅書き換え
  if (sim < 0.5) return "large_rewrite";

  return null;
}

// 検出したズレを aix_feature_suggestions に alignment_fix として自動登録する
// （feedback_aix_improvement_flow: AIX改善はコード直パッチ禁止・必ずAI提案タブ経由で行う）
// dedup: 同じ aix_type の alignment_fix が過去7日以内に pending で存在すれば skip
async function registerAlignmentFix(params: {
  aixType: string;
  aiDraft: string;
  sentReply: string;
  sim: number;
  conversationId: string | null;
}): Promise<void> {
  const { aixType, aiDraft, sentReply, sim, conversationId } = params;
  try {
    const diffType = detectAlignmentMismatch(aiDraft, sentReply, sim);
    if (!diffType) return;

    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: exists } = await supabase
      .from("aix_feature_suggestions")
      .select("id")
      .eq("suggestion_type", "alignment_fix")
      .eq("action_type", aixType)
      .eq("status", "pending")
      .gte("created_at", sevenDaysAgo)
      .limit(1);
    if (exists && exists.length > 0) return;

    const actionLabel = AIX_ACTION_LABELS[aixType] ?? aixType;
    const { error } = await supabase.from("aix_feature_suggestions").insert({
      suggestion_type: "alignment_fix",
      suggested_title: `[ズレ検出] ${actionLabel}: ${ALIGNMENT_DIFF_LABEL[diffType]}`,
      // description は「なぜ必要か」の1文に絞る（AI文/実送信文は implementation_notes に構造化保存し、
      // 改善案タブのズレ検出カードが省略なし・区分表示でレンダリングする）
      description: `【${actionLabel}】AIの生成文とスタッフの実送信文に「${ALIGNMENT_DIFF_LABEL[diffType]}」が発生しています。AIの生成精度を上げることでスタッフの手修正作業を削減できます。`,
      implementation_notes: JSON.stringify({
        mismatch_type: diffType,
        mismatch_label: ALIGNMENT_DIFF_LABEL[diffType],
        ai_draft: clipChars(aiDraft, 300),
        sent_text: clipChars(sentReply, 300),
        action_type: aixType,
        action_label: actionLabel,
        similarity: Math.round(sim * 100) / 100,
        conversation_id: conversationId,
        detected_at: new Date().toISOString(),
        explanation: "このズレを解消すればスタッフの手修正が不要になり、AIX生成の精度が上がります",
      }),
      action_type: aixType,
      status: "pending",
      proposal_category: "mismatch_fix",
    });
    if (error) console.warn("[save-reply-example] registerAlignmentFix insert error:", error.message);
  } catch (e) {
    console.warn("[save-reply-example] registerAlignmentFix failed:", e);
  }
}

// 修正量(sim)に応じてimportanceを変動させる（膨張防止）
// sim < 0.4 = 大幅修正 → 9 / 0.4〜0.65 = 中程度 → 8 / 0.65〜0.9 = 微修正 → 7
function diffImportance(sim: number): number {
  if (sim < 0.4) return 9;
  if (sim < 0.65) return 8;
  return 7;
}

// ─── ① 差分分析（AIドラフト修正からの逆学習）→ 修正量に応じたimportanceで保存 ───
async function analyzeDiff(
  exampleId: string,
  conversationState: string,
  customerMessage: string,
  aiDraft: string,
  sentReply: string,
  sim = 0.5
) {
  const text = await callSonnet(`あなたはスモラ（賃貸仲介）のLINE営業AIのトレーナーです。
スタッフが修正した内容から、次回のAI生成を改善するルールを抽出してください。

【スモラのLINEスタイル（前提として必ず守ること）】
・絵文字（😊 😌 🌟 ✨ ✅）は積極的に使う — スモラの特徴。スタッフが1つ減らしても「絵文字禁止」ルールを生成しない
・「させて頂きます」「頂きます」の多用は正しい丁寧語スタイル
・「本日中に〜します！！」などの積極的な行動宣言はスモラの強み
・「全力でサポートします！！」などの約束表現はスモラのスタイル — 「過度」ではない
・顧客名（〇〇さん）は文頭で積極的に呼びかける — 多用は正しい
・感嘆符「！」「！！」を文脈で使い分けるのは正しい
・営業的な条件提示（割引・初期費用・スモ割）は積極的に伝える

【注意：以下は絶対に生成しないルール】
× 「絵文字を避けること」「絵文字を減らすこと」
× 「営業的な表現を控えること」「条件提示を控えること」
× 「過度な約束を避けること」
× 「顧客名の使用を控えること」

【お客様のメッセージ】
${customerMessage}

【AIが生成した文案（修正前）】
${aiDraft}

【スタッフが実際に送った文（修正後）】
${sentReply}

【重要】スタッフはLINEで1つの返信を2〜3通に分けて送ることがよくあります。
送信文がAI文案より短い場合、「削除・短縮した」のではなく「分割して送った」可能性が高いです。
その場合は「AI文案が長すぎた」「冗長だった」「削りすぎた」等のルールは絶対に生成しないこと。
分析は「文体・言い回し・言葉の選び方・構成の変化」に集中すること。

以下を分析してJSONのみで返答（説明不要）：
{
  "ai_mistake": "AIが間違えた点（スモラスタイルの観点で・1〜2文）",
  "correction_pattern": "スタッフがどう直したか・何を重視したか（スモラスタイルの観点で・1〜2文）",
  "rule": "次回から守るべきルール（スモラスタイルに沿った具体的な1文）"
}`);

  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return;
    const analysis = JSON.parse(match[0]) as {
      ai_mistake: string;
      correction_pattern: string;
      rule: string;
    };

    const diffImp = diffImportance(sim);
    // 改善①: insert直書き → upsertKnowledge（embedding付与・類似ルールマージ・重複排除）
    // MED-03修正: analyze-diffsのポリシーと統一で category=pattern（principleはフォールバック経路で除外される）
    // ※ 2エントリに同一embeddingを与えると upsertKnowledge の similarity>0.92 で相互マージされるため、
    //   [差分学習]=trigger_example（顧客メッセージ）/ [修正対比]=content ベースで別々に embedding 化する
    const diffEntries = [
      {
        title: `[差分学習] ${(analysis.ai_mistake || "").slice(0, 30)}`,
        content: analysis.rule,
        importance: diffImp,
        embInput: buildKnowledgeEmbeddingInput({ trigger_example: customerMessage, rule: analysis.rule, conversation_state: conversationState || undefined }),
      },
      {
        title: `[修正対比] ${conversationState}`,
        content: analysis.correction_pattern,
        importance: Math.max(7, diffImp - 1),
        embInput: buildKnowledgeEmbeddingInput({ content: analysis.correction_pattern, conversation_state: conversationState || undefined }),
      },
    ];
    for (const entry of diffEntries) {
      if (!entry.content) continue;
      const embedding = entry.embInput ? await generateEmbedding(entry.embInput) : null;
      await upsertKnowledge(supabase, {
        title: entry.title,
        content: entry.content,
        category: "pattern",
        importance: entry.importance,
        ...(conversationState ? { conversation_state: conversationState } : {}),
        source_example_id: exampleId,
        ...(embedding ? { embedding } : {}),
      }).catch((e) => console.error("analyzeDiff upsert error:", e));
    }
  } catch (e) {
    console.error("analyzeDiff error:", e);
  }
}

// ─── ②③ フレーズ抽出（重複排除 + priority 昇格）→ phrase_dictionary ────────
// isStarred=true の場合: 新規priority=18、boost=+5（即座にfetchPhrases>=10に反映）
// 通常の場合: 新規priority=5、boost=+1（累積で徐々に昇格）
async function extractAndSavePhrases(conversationState: string, sentReply: string, isStarred: boolean) {
  const phraseCategory = STATE_TO_PHRASE_CATEGORY[conversationState];
  if (!phraseCategory) return;

  // 既存フレーズを取得
  const { data: existing } = await supabase
    .from("phrase_dictionary")
    .select("id, phrase, priority")
    .eq("category", phraseCategory)
    .limit(100);

  const existingPhrases = (existing || []).map((r) => r.phrase as string);
  const existingMap = Object.fromEntries(
    (existing || []).map((r) => [r.phrase as string, { id: r.id as number, priority: r.priority as number }])
  );

  // F3: インデックスベースのboost選択。Claudeが文字列を微妙に変えて完全一致ミスするのを防ぐ
  const existingList = existingPhrases.length > 0
    ? `\n\n【既存フレーズ（類似はboostに番号で指定）】\n${existingPhrases.map((p, i) => `${i + 1}: ${p}`).join("\n")}`
    : "";

  const text = await callHaiku(`以下のLINE賃貸営業メッセージから再利用できるフレーズを抽出してください。

【メッセージ】
${sentReply}${existingList}

ルール：
・15〜50文字程度のスモラらしいフレーズを抽出
・固有情報（物件名・金額・部屋番号・人名）は含めない
・お客様の名前が入っている場合は除去して汎用的なフレーズにする（テンプレート変数は使わない）
・お客様が「審査まで進めたい」「早く手続きしたい」「値引きしてほしい」等の特殊な要望を自ら言っている場合、その条件が入った応答フレーズは抽出しない（汎用的でないため）
・既存フレーズと同一・類似のものは "boost" に番号で入れる（例: [1, 3]）
・完全に新しいものだけ "new" に入れる（0件でもOK）
・JSONのみ返答

{"new": ["新フレーズ1"], "boost": [1, 3]}`, 512);

  try {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return;
    const { new: newPhrases = [], boost: boostRaw = [] } = JSON.parse(match[0]) as {
      new: string[];
      boost: (number | string)[];
    };
    // F3: 番号→フレーズ文字列に変換（後方互換で文字列のままの場合も文字列一致にフォールバック）
    const boostPhrases = boostRaw.map((b) => {
      if (typeof b === "number") return existingPhrases[b - 1] ?? null;
      return existingPhrases.find((p) => p === b) ?? null;
    }).filter((p): p is string => p != null);

    // ☆の場合は高priority(18)で即反映、通常は5で累積昇格
    const newPriority = isStarred ? 18 : 5;
    const boostAmount = isStarred ? 5 : 1;
    const boostCap    = isStarred ? 25 : 15;

    // 新フレーズを挿入（{{}} テンプレート変数を含む場合は除外）
    for (const phrase of newPhrases) {
      if (typeof phrase === "string" && phrase.trim() && !/\{/.test(phrase)) {
        await supabase.from("phrase_dictionary").insert({
          category: phraseCategory,
          phrase: phrase.trim(),
          priority: newPriority,
          role: "auto_extracted",
        });
      }
    }

    // 類似フレーズの priority を昇格（☆は+5、通常は+1）
    for (const boostPhrase of boostPhrases) {
      if (typeof boostPhrase !== "string") continue;
      // A03: 8文字プレフィックス部分一致は誤マッチを生む（「ご内覧ありがとう」が「ご内覧のご案内」にヒット等）→ 完全一致のみ
      const found = existingMap[boostPhrase];
      if (found) {
        await supabase
          .from("phrase_dictionary")
          .update({ priority: Math.min(boostCap, (found.priority || 5) + boostAmount) })
          .eq("id", found.id);
      }
    }
  } catch (e) {
    console.error("extractAndSavePhrases error:", e);
  }
}

// ─── PATCH: 既存レコードを☆に更新して差分学習を再実行 ────────────────────────
// isAutoStar=true（auto-star-winners等のバッチ経由）の場合はAnthropic分析チェーンを
// 実行しない（☆フラグ更新のみ）。大量☆付与時のコスト暴発を防止する。
export async function PATCH(req: NextRequest) {
  let id: string, is_starred: boolean, isAutoStar: boolean | undefined;
  try {
    ({ id, is_starred, isAutoStar } = await req.json() as {
      id: string;
      is_starred: boolean;
      isAutoStar?: boolean;
    });
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }
  if (!id) return NextResponse.json({ ok: false, error: "id required" }, { status: 400 });

  // 既存レコードを取得（2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）: 段の表をこの最初の読みと並べて読み、行の会話 id つきで入れ物に入る＝待ちは増えない）
  const [stage0, { data: existing }] = await Promise.all([
    loadSwitchStageCtx(null),
    supabase
      .from("ai_reply_examples")
      .select("id, conversation_state, customer_message, sent_reply, ai_draft, was_ai_used, was_ai_modified, entry_source, conversation_id")
      .eq("id", id)
      .maybeSingle(),
  ]);

  if (!existing) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });
  enterSwitchStage({ ...stage0, conversationId: (existing as { conversation_id?: string | null }).conversation_id ?? null });
  // 2026-09-27: テスト用の会話（YUMA）の行は☆・差分学習の対象にしない
  if (isTestConversation((existing as { conversation_id?: string | null }).conversation_id)) return NextResponse.json({ ok: true, skipped: true, reason: "test_conversation" });

  // is_starred を更新
  await supabase.from("ai_reply_examples").update({ is_starred }).eq("id", id);

  if (!is_starred) return NextResponse.json({ ok: true });

  // 🚫 バッチ☆（auto-star-winners）→ LLM分析はスキップ（☆フラグのみで完了）
  // 手動☆1件ずつと違い、バッチは一度に数十件走るためHaiku×3/件のコストが暴発する
  if (isAutoStar) {
    return NextResponse.json({ ok: true, skippedAnalysis: true });
  }

  // 🚫 AI自己強化ループ防止: AIが生成してスタッフが無修正で送った例はLLM分析スキップ
  // was_ai_used=true && was_ai_modified=false = AIドラフトそのまま → 差分なし → 学習ノイズのみ
  // 無修正送信 → 挿入時に自動スター済み。LLM差分分析は不要（差分がないため）。
  if ((existing.was_ai_used as boolean) && !(existing.was_ai_modified as boolean)) {
    return NextResponse.json({ ok: true, skippedAnalysis: true });
  }
  // 🚫 AIX由来は通常返信ナレッジへの学習をスキップ（phrase_dictionary/ai_reply_knowledge への混入防止）
  if ((existing.entry_source as string | null) === "aix_action") {
    return NextResponse.json({ ok: true, skippedAnalysis: true });
  }
  // 🚫 2026-09-11 データ衛生: 生成失敗文（送信文）・テスト送信はナレッジ化しない（☆フラグ自体は人の操作なので残す）
  if (!isUsableExampleText(existing.sent_reply as string | null)) {
    return NextResponse.json({ ok: true, skippedAnalysis: true, reason: "unusable_sent_reply" });
  }
  // 生成失敗文の下書きは「AIの誤り」ではないので差分学習に使わない
  const usableDraft = isUsableAiDraft(existing.ai_draft as string | null) ? (existing.ai_draft as string) : null;
  // 2026-11-28 作業員L（統括役の決め・申込以降を学びに使わない）: 検索の外（rag_excluded）の手本は、☆を付けてもナレッジ・フレーズ・差分・自動ナレッジを作らない
  //   （新規保存の道は 10/09 から止めていたが、☆の道は entry_source を見ずに作っていた＝お客様の発言でナレッジを作り埋め込んでいた）。☆の印そのものは残す
  if ((existing.entry_source as string | null) === RAG_EXCLUDED_ENTRY_SOURCE) {
    return NextResponse.json({ ok: true, skippedAnalysis: true, reason: "rag_excluded" });
  }

  // ☆追加時 → 星ブーストで再分析（aiDraft があれば差分学習も実行）
  // after()化: ☆フラグ更新（最低限の保存）は完了済みのため、Sonnet分析チェーンは
  // レスポンス返却後に実行する（スタッフがタブを閉じても学習が完走する）
  after(async () => {
    const jobs: Promise<void>[] = [
      analyzeAndSaveKnowledge(existing.id, existing.conversation_state, existing.customer_message, existing.sent_reply, true),
      extractAndSavePhrases(existing.conversation_state, existing.sent_reply, true),
    ];
    if (usableDraft) {
      const patchSim = textSimilarity(usableDraft.trim(), (existing.sent_reply as string).trim());
      jobs.push(analyzeDiff(existing.id, existing.conversation_state, existing.customer_message, usableDraft, existing.sent_reply, patchSim));
    }
    // 401修正: 旧実装ではブラウザ（app/page.tsx starMessage）が /api/auto-knowledge を
    // Authorizationヘッダなしで叩いて常に401だった。サーバー側から直接呼ぶ。
    // ☆ = スタッフが承認した良い修正 → AI案と送信文の差分を自動ナレッジ化
    if (usableDraft && (existing.was_ai_modified as boolean)) {
      jobs.push(
        learnFromModifiedExample({
          exampleId: existing.id as string,
          aiDraft: usableDraft,
          sentReply: existing.sent_reply as string,
          conversationState: existing.conversation_state as string,
          customerMessage: existing.customer_message as string,
        })
          .then(() => undefined)
          .catch((e) => console.error("[save-reply-example] auto-knowledge failed:", e))
      );
    }
    await Promise.all(jobs);

    // PATCH分析後に diff_analyzed_at を更新 → 翌朝cronの二重処理を防止
    await supabase.from("ai_reply_examples")
      .update({ diff_analyzed_at: new Date().toISOString() })
      .eq("id", id);
  });

  return NextResponse.json({ ok: true });
}

// ─── カレンダー自動登録 ──────────────────────────────────────────────────────
// 「明日確認します」「〇月〇日にご連絡します」等の約束をcalendar_eventsへ自動登録
const COMMITMENT_RE = /明日|明後日|本日|今日|来週|今週中?|週明け|[0-9０-９]{1,2}[\/月][0-9０-９]{1,2}|\d+月\d+日|\d+日(?:まで|中|以内|に|より|以降)|[0-9０-９]{1,2}\s*[:：時]\s*[0-9０-９]{0,2}|午前中|朝一|(?:でき|出来|撮影し)次第|有効期限|期限|テレビ電話|御?見積書|お?見積も?り|ピックアップ/;

async function detectAndCreateCalendarEvent({
  sentReply,
  conversationId,
  sentAt,
}: {
  sentReply: string;
  conversationId: string;
  sentAt?: string;
}): Promise<void> {
  if (!COMMITMENT_RE.test(sentReply) || sentReply.length < 15) return;
  // 2026-09-16 竹内（Hina 事例）「なんで見積書が入ってしまったのか」:
  //   物件のオススメの本文「🌟Jino花園町（オススメポイント）家賃78,000円…」を Haiku が「御見積書送付」と読み、
  //   カレンダーに「𝐻𝑖𝑛𝑎 御見積書送付 Jino花園町」が入っていた（14:54）。
  //   送信時の記録（classifyStaffTextFacts）で「送った・約束した」が分かる通は、決定論の経路（【必ず】の行）が作るので
  //   Haiku に読ませない（費用の数字を見て見積書と誤読する余地を残さない）。
  //   分類できない通（内覧の待ち合わせ・申込・電話・写真 等）だけ従来どおり Haiku で拾う
  try {
    const { classifyStaffTextFacts } = await import("@/app/lib/action-ledger");
    const known = classifyStaffTextFacts(sentReply, sentAt ?? null)
      .filter((e) => ["pickup_declared", "estimate_declared", "confirmation_promised", "properties_sent", "estimate_sent"].includes(e.kind));
    if (known.length > 0) {
      console.log(JSON.stringify({ tag: "calendar:haiku-skipped", conversationId, kinds: known.map((e) => e.kind) }));
      return;
    }
  } catch { /* 分類に失敗した時は従来どおり Haiku で拾う */ }

  // JST基準で今日/明日を算出（サーバーTZ非依存。brain-core と同じ方式）
  const baseMs = sentAt ? new Date(sentAt).getTime() : Date.now();
  const today = new Date(baseMs + 9 * 60 * 60 * 1000);
  const tomorrow = new Date(today.getTime() + 86400000);
  const DOW = ["日","月","火","水","木","金","土"];
  const todayStr = `${today.getUTCFullYear()}年${today.getUTCMonth()+1}月${today.getUTCDate()}日（${DOW[today.getUTCDay()]}）`;
  const todayDateStr = today.toISOString().slice(0, 10);
  const tomorrowDateStr = tomorrow.toISOString().slice(0, 10);

  const raw = await callHaiku(`以下はLINE不動産営業のスタッフが送った返信メッセージです。
「明日確認します」「〇月〇日にご連絡します」などスタッフが将来に行動を約束している場合のみ、日時と内容をJSONで返してください。
お客様への依頼・質問・単なる日程の言及は対象外です。
「新着が出次第」「空室が出次第」等、外部イベント待ちの継続約束は has_commitment: false にすること。

【date の決め方（最重要）】
文中に「明日中に」「明日お送りします」「明後日」「〇日までに」「来週」等、明示的な期限・日付がある場合は必ずその日付を date にすること（明日=${tomorrowDateStr}）。カテゴリ別のデフォルト日付は「明示的な日付が無い場合のみ」使う。

物件ピックアップ・物件を探して送る約束（「ピックアップでき次第ご連絡します」「お部屋をいくつかピックアップしてご連絡します」「お部屋をピックアップしてご連絡させて頂きます」「物件をご用意してお送りします」「募集中のお部屋を全て確認させて頂き、お送りさせて頂きます」「お部屋を確認してお送りします」等）は has_commitment: true・all_day: true・event_type="property_send" とし、date は明示的な日付があればその日付、なければ ${todayDateStr} とすること。
見積書・御見積書・お見積もりを作成・送付する約束（「見積書をお送りします」「御見積書をご用意します」「見積書を作成してご連絡します」「お見積もりをお送りします」等）は has_commitment: true・all_day: true・event_type="estimate_sheet" とし、date は明示的な日付があればその日付（「明日見積書をお送りします」→${tomorrowDateStr}）、なければ ${todayDateStr} とすること。
スタッフが能動的に行動して結果を連絡する約束（「交渉でき次第ご連絡します」「確認でき次第お知らせします」「折り返しご連絡します」等）は has_commitment: true・all_day: true・event_type="follow_up" とし、date は明示的な日付があればその日付、なければ ${tomorrowDateStr} とすること。

今日の日付: ${todayStr}（明日: ${tomorrowDateStr}）

【スタッフ送信文】
${sentReply}

JSONのみ（コードブロック不要）:
{"has_commitment":true,"date":"YYYY-MM-DD","time":"HH:MM or null","all_day":false,"title":"カレンダーイベントタイトル（例: 内覧 エルシオン201, 申込期限 22:00まで）","event_type":"viewing|application|phone|photo|property_send|estimate_sheet|follow_up|other"}
event_typeの値:
- "viewing": 内覧・案内・待ち合わせ・現地集合の約束（日時が1つに決まった待ち合わせだけ。「9/18(金) 10:30〜11:30 17:00〜18:30 ご案内可能です」「本日ご内覧如何でしょうか」等の候補日時の提示・お伺いは約束ではない → has_commitment: false）
- "application": 申込フォーム有効期限・書類締切・申込手続き
- "phone": 電話・テレビ電話・ビデオ通話アポ
- "photo": 室内撮影・写真撮影
- "property_send": 物件ピックアップ・物件送付約束
- "estimate_sheet": 見積書・御見積書の作成・送付約束
- "follow_up": 交渉・確認・折り返し連絡などスタッフが能動的にフォローアップする約束
- "other": それ以外
all_dayは時刻が特定できない場合のみtrue。時刻があればfalseにしtime("HH:MM")を埋める。
「新着が出次第」「空室が出次第」等、外部イベント・在庫待ちは has_commitment: false にすること。
「ピックアップでき次第」「物件をご用意してご連絡」「お部屋を全て確認してお送りします」等、物件を探して送る約束は has_commitment: true・all_day: true・event_type="property_send"。date は文中の明示的な日付を優先し、無ければ ${todayDateStr}。
「見積書をお送りします」「御見積書をご用意します」「お見積もりをお送りします」等、見積書・お見積もり送付の約束は has_commitment: true・all_day: true・event_type="estimate_sheet"。date は文中の明示的な日付を優先し、無ければ ${todayDateStr}。
「交渉でき次第」「確認でき次第」「折り返し連絡」等、スタッフが能動的に行動して連絡する約束は has_commitment: true・all_day: true・event_type="follow_up"。date は文中の明示的な日付を優先し、無ければ ${tomorrowDateStr}。
例: 「明日中に募集中のお部屋を全て確認させて頂き、お送りさせて頂きます」→ {"has_commitment":true,"date":"${tomorrowDateStr}","time":null,"all_day":true,"title":"物件ピックアップ送付","event_type":"property_send"}
約束がなければ: {"has_commitment":false}`, 200);

  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return;
  let parsed: { has_commitment?: boolean; date?: string; time?: string | null; all_day?: boolean; title?: string; event_type?: string };
  try { parsed = JSON.parse(m[0]); } catch { return; }
  if (!parsed.has_commitment || !parsed.date || !parsed.title) return;
  if (isNaN(new Date(parsed.date).getTime())) return;

  const startAt = (!parsed.all_day && parsed.time && /^\d{2}:\d{2}$/.test(parsed.time))
    ? `${parsed.date}T${parsed.time}:00+09:00`
    : `${parsed.date}T10:00:00+09:00`;

  let customerName: string | null = null;
  try {
    // 2026-09-16: 存在しない display_name 列を select していて毎回失敗 → 9/1 以降 199 件が全部お客様名なしだった
    const { data: conv } = await supabase.from("conversations")
      .select("customer_name").eq("id", conversationId).single();
    const c = conv as { customer_name?: string | null } | null;
    customerName = c?.customer_name || null;
  } catch { /* ignore */ }

  const title = customerName ? `${customerName} ${parsed.title}` : parsed.title;
  const eventType = parsed.event_type ?? "other";

  // 同日・同会話・同種の未完了イベントが既にあれば重複登録しない
  // （ブレインの createCalendarEventFromBrainAction が先に登録している場合があるため）
  try {
    const { data: existing } = await supabase
      .from("calendar_events")
      .select("id")
      .eq("conversation_id", conversationId)
      .eq("event_type", eventType)
      .gte("start_at", `${parsed.date}T00:00:00+09:00`)
      .lte("start_at", `${parsed.date}T23:59:59+09:00`)
      .eq("is_done", false)
      .limit(1);
    if (existing && existing.length > 0) return;
  } catch { /* 重複チェック失敗時は登録を続行 */ }

  // 内覧の場合は編集しやすい構造化notesで保存（手動フォームと同じ形式）
  let autoNotes: string;
  if (eventType === "viewing") {
    autoNotes = `件数: 1件\n物件: （未確定）（現地）`;
  } else {
    autoNotes = clipChars(sentReply, 200);
  }

  await supabase.from("calendar_events").insert({
    title,
    event_type: eventType,
    customer_name: customerName,
    conversation_id: conversationId,
    start_at: startAt,
    all_day: parsed.all_day ?? true,
    notes: autoNotes,
  });

  // 売上番長グループに通知（fire-and-forget）
  void notifyCalendarCreated({
    customerName,
    eventType,
    startAt,
    allDay: parsed.all_day ?? true,
    title,
    rawTitle: parsed.title,
  });
}

// ─── カレンダー登録通知 ──────────────────────────────────────────────────────
// calendar_events へ自動登録した際に売上番長LINEグループへ通知する
async function notifyCalendarCreated({
  customerName,
  eventType,
  startAt,
  allDay,
  title,
  rawTitle,
}: {
  customerName: string | null;
  eventType: string;
  startAt: string;
  allDay: boolean;
  title: string;
  rawTitle?: string;
}): Promise<void> {
  try {
    const token = process.env.LINE_HANBANCYO_CHANNEL_ACCESS_TOKEN ?? process.env.LINE_SUMORA_CHANNEL_ACCESS_TOKEN;
    if (!token) return;
    let groupId: string | null = process.env.LINE_STAFF_GROUP_ID ?? null;
    if (!groupId) {
      const { data: grp } = await supabase.from("hanbancyo_settings").select("value").eq("key", "group_id").maybeSingle();
      groupId = (grp?.value as string) ?? null;
    }
    if (!groupId) return;

    const EVENT_TYPE_LABEL: Record<string, string> = {
      viewing: "内覧",
      application: "申込",
      phone: "電話",
      photo: "撮影",
      property_send: "物件ピックアップ",
      estimate_sheet: "御見積書送付",
      follow_up: "フォローアップ",
      other: "その他",
    };
    const label = EVENT_TYPE_LABEL[eventType] ?? eventType;

    // JSTで日付・時刻を整形（サーバーTZに依存しないようUTCゲッターを使用）
    const JST_OFFSET = 9 * 60 * 60 * 1000;
    const jstEv = new Date(new Date(startAt).getTime() + JST_OFFSET);
    const jstNow = new Date(Date.now() + JST_OFFSET);
    const todayStr = jstNow.toISOString().slice(0, 10);
    const tomorrowStr = new Date(jstNow.getTime() + 86400000).toISOString().slice(0, 10);
    const evDateStr = jstEv.toISOString().slice(0, 10);

    let dateLabel: string;
    if (evDateStr === todayStr) dateLabel = "本日";
    else if (evDateStr === tomorrowStr) dateLabel = "明日";
    else dateLabel = `${jstEv.getUTCMonth() + 1}月${jstEv.getUTCDate()}日`;

    const timeLabel = allDay ? "終日" : `${String(jstEv.getUTCHours()).padStart(2, "0")}:${String(jstEv.getUTCMinutes()).padStart(2, "0")}`;
    const nameStr = customerName ? `${customerName}｜` : "";

    const text = `📅 ${nameStr}${label}\n${dateLabel} ${timeLabel}`;

    await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ to: groupId, messages: [{ type: "text", text }] }),
    });

    // 申込ツール（screening-admin daily_tasks）にも同期（取りこぼし防止）
    const screeningUrl = process.env.SCREENING_ADMIN_SUPABASE_URL;
    const screeningKey = screeningAdminSupabaseKey();
    if (screeningUrl && screeningKey) {
      const EVENT_EMOJI: Record<string, string> = {
        viewing: "🔍", application: "📋", phone: "📞", photo: "📸",
        property_send: "🏠", estimate_sheet: "📄", follow_up: "📋", other: "📌",
      };
      const emoji = EVENT_EMOJI[eventType] ?? "📅";
      const sbScreening = createClient(screeningUrl, screeningKey);
      await sbScreening.from("daily_tasks").insert({
        id: `dt_sumora_${Date.now()}`,
        customer_name: customerName ?? "",
        content: `${emoji} ${customerName ? `[${customerName}] ` : ""}${rawTitle ?? title}`,
        date: evDateStr,
        time: allDay ? "" : `${String(jstEv.getUTCHours()).padStart(2, "0")}:${String(jstEv.getUTCMinutes()).padStart(2, "0")}`,
        end_time: "",
        done: false,
        created_at: evDateStr,
      });
    }
  } catch { /* 失敗は無視 */ }
}

// ─── カレンダー消込 ──────────────────────────────────────────────────────────
// AIXの見積書送付（estimate_sheet）・物件ピックアップ送付（property_send）は「約束の履行」送信。
// 送信確定（save-reply-example到達）時点で、同会話の同種未完了イベントを自動でis_done=trueにする
async function markCalendarEventsDone(
  conversationId: string,
  eventType: "estimate_sheet" | "property_send",
): Promise<void> {
  const { error } = await supabase
    .from("calendar_events")
    .update(calendarDonePatch(true))
    .eq("conversation_id", conversationId)
    .eq("event_type", eventType)
    .eq("is_done", false);
  if (error) console.error("[save-reply-example] calendar mark-done failed:", error.message);
}

// ─── daily_tasks 消込 ────────────────────────────────────────────────────────
// AIXで物件送付 / 見積書送付したとき、screening-admin の daily_tasks で
// 同じ顧客名・同種の未完了タスクを自動的に done=true にする（fire-and-forget）
async function markRelatedDailyTasksDone(
  conversationId: string,
  eventType: "estimate_sheet" | "property_send",
): Promise<void> {
  try {
    // 11/18 統括役の決め: 一度も動いていなかった処理で、申込ツールのタスクを自動で済みにする（スタッフの目に見える物が変わる）＝既定は shadow（何件済みにするかを記録だけ・書かない）。
    //   on で済みにする・off で読みもしない。数日の件数を見て竹内さんに確かめてから on
    const autodoneMode = (process.env.DAILY_TASKS_AUTODONE ?? "shadow").trim().toLowerCase();
    if (autodoneMode === "off") return;
    const screeningUrl = process.env.SCREENING_ADMIN_SUPABASE_URL;
    const screeningKey = screeningAdminSupabaseKey();
    if (!screeningUrl || !screeningKey) return;

    // 顧客名を conversations テーブルから取得
    let customerName: string | null = null;
    try {
      const { data: conv } = await supabase
        .from("conversations")
        // 2026-11-18 作業員H: conversations に display_name の列は無い（915行と同じ穴）＝この読みは毎回 42703 で落ち、customerName が null のまま return していた
        //   （本番ログ 11/18 03:16・03:21）。AIX で物件送付・見積書送付した時の screening-admin の daily_tasks の自動の済みが一度も動いていなかった。
        //   customer_name だけを読む（DAILY_TASKS_AUTODONE: 既定 shadow＝記録だけ・on で済みにする・off で何もしない）
        .select("customer_name")
        .eq("id", conversationId)
        .single();
      const c = conv as { customer_name?: string } | null;
      customerName = c?.customer_name || null;
    } catch { /* ignore */ }

    if (!customerName) return; // 顧客名がなければスキップ

    const sbScreening = createClient(screeningUrl, screeningKey);

    // eventType に応じてコンテンツフィルターを設定
    const contentFilter =
      eventType === "property_send"
        ? "content.like.%物件ピックアップ%,content.like.%🏠%,content.like.%物件送%,content.like.%物件おく%,content.like.%物件オスス%,content.like.%物件おすす%"
        : "content.like.%御見積書%,content.like.%見積書%,content.like.%📄%";

    // 同じ顧客名・未完了・対象キーワードを含むタスクを取得
    const { data: tasks, error: fetchError } = await sbScreening
      .from("daily_tasks")
      .select("id")
      .eq("customer_name", customerName)
      .eq("done", false)
      .or(contentFilter);

    if (fetchError) {
      console.error("[save-reply-example] markRelatedDailyTasksDone fetch failed:", fetchError.message);
      return;
    }
    if (!tasks || tasks.length === 0) return;
    if (autodoneMode !== "on") { console.log(JSON.stringify({ tag: "daily-tasks-autodone:shadow", conversationId, eventType, would_mark_done: tasks.length })); return; }

    // 対象タスクを一括で done=true に更新
    const ids = (tasks as { id: string }[]).map((t) => t.id);
    const { error: updateError } = await sbScreening
      .from("daily_tasks")
      .update({ done: true })
      .in("id", ids);

    if (updateError) {
      console.error("[save-reply-example] markRelatedDailyTasksDone update failed:", updateError.message);
    }
  } catch (e) {
    console.error("[save-reply-example] markRelatedDailyTasksDone error:", e);
  }
}

// ─── POST ────────────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  type PostBody = {
    conversationState: string;
    customerMessage: string;
    sentReply: string;
    aiDraft?: string;
    isStarred?: boolean;
    replyAngle?: string;
    previousStaffMessage?: string;
    conversationId?: string;
    sentAt?: string;
    skipNormalize?: boolean;
    isAutoStar?: boolean; // バッチ経由（auto-star-winners等）→ LLM分析チェーンを抑止
    aiComponents?: Record<string, string> | null; // 物件ピックアップした コンポーネント別生成結果
    template_id?: string | null; // 使ったテンプレートのID（テンプレート成果学習ループ用）
    entry_source?: string; // 'line_reply'（LINE返信AI由来）| 'aix_action'（AIX生成文由来）
    aix_action?: string; // AIXボタン種別（property_recommendation / viewing_invite 等・サブキー付き含む）。entry_source='aix_action' のとき AixModal が渡す
    customer_intent?: string; // 顧客意図（brain出力優先・なければサーバー側でキーワード分類）
    // 2026-09-09 Fable5 往復文脈: 送信時点の conversations.ai_draft_check.tpo_debug（substance / turnPair / finalCheckCodes）。
    // page.tsx は checkResult.tpo_debug をそのまま送る。行単位の TPO×実質×編集率 集計用（reply_context_snapshot JSONB）
    tpoDebug?: Record<string, unknown> | null;
  };
  let body: PostBody;
  try {
    body = await req.json() as PostBody;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }
  const {
    conversationState: rawState,
    customerMessage: customerMessageIn,
    sentReply: sentReplyIn,
    aiDraft: aiDraftIn,
    isStarred,
    previousStaffMessage,
    conversationId,
    sentAt,
    skipNormalize,
    isAutoStar,
    aiComponents,
    entry_source,
    aix_action,
  } = body;
  // 2026-10-08 手本の個人情報（入口）: 申込フォームの記入・身分証の書き起こし・携帯等の値は、手本・ナレッジの学習・埋め込みに入れる前に伏せる
  //   （手本は他のお客様の返信生成に「お客様: 「…」」でそのまま渡る。事故 9bbf9b90）。判定は example-pii-guard.ts・戻す: EXAMPLE_PII_SAVE_GUARD=off
  const piiSafe = sanitizeExampleFields({ customerMessage: customerMessageIn, sentReply: sentReplyIn, aiDraft: aiDraftIn }, process.env);
  if (piiSafe.hits.length) console.log(JSON.stringify({ tag: "example-pii:save-redacted", route: "save-reply-example", conversationId: body.conversationId ?? null, hits: piiSafe.hits }));
  const customerMessage = piiSafe.fields.customerMessage as string;
  const sentReply = piiSafe.fields.sentReply as string;
  const aiDraftRaw = piiSafe.fields.aiDraft;
  // 2026-09-11 データ衛生（統合設計 §7）: 生成失敗文の下書きは「AIの下書きが無かった」扱い
  //   （旧実装は無修正送信＝wasAiUsed で autoStarred が付き、失敗文が☆付きの正解例として保存されていた）
  const aiDraft = isUsableAiDraft(aiDraftRaw) ? aiDraftRaw : undefined;
  // 送信文そのものが失敗文なら保存も学習チェーンも起動しない（行を作らない。既存行は読む側で除外）
  if (isGenerationFailureText(sentReply)) {
    return NextResponse.json({ ok: true, skipped: true, reason: "generation_failure_text" });
  }
  // 2026-09-27 竹内: テスト用の会話（YUMA）は返信の手本・ナレッジの答え合わせ・言い回しの学習に入れない（行を作らない）
  if (isTestConversation(conversationId)) {
    return NextResponse.json({ ok: true, skipped: true, reason: "test_conversation" });
  }
  // 2026-12-23 作業員W1（統括役の決め A・#1473 の続き・station-map bdeab349c／W2 9f8253d59 と同じ型）: 保存の後の学び（after の中・IMAGE_READ_NOT_FORM ほか）が入れ物の外だった（本番ログ 12/23: 5回 env だけ）。会話 id つきで入れ物に入る（after は呼んだ時の入れ物を持って行く）
  enterSwitchStage(await loadSwitchStageCtx(conversationId ?? null));
  const templateId = typeof body.template_id === "string" ? body.template_id : null;
  let replyAngle = typeof body.replyAngle === "string" ? body.replyAngle : null;

  // customer_intent: brainからの値を優先・なければキーワード自動分類
  const CUSTOMER_INTENTS = new Set(["question", "consultation", "desire", "decision", "positive", "negative", "chat"]);
  const rawIntent = typeof body.customer_intent === "string" ? body.customer_intent : null;
  const customerIntent: string | null = (() => {
    if (rawIntent && CUSTOMER_INTENTS.has(rawIntent)) return rawIntent;
    const msg = (customerMessage ?? "").trim();
    if (!msg || msg === "（初回連絡）") return null;
    if (/[？?]|ですか|でしょうか|ますか/.test(msg)) return "question";
    if (/悩ん|迷っ|どうしよう|どうすれば|相談|アドバイス/.test(msg)) return "consultation";
    if (/したい|欲しい|見たい|行きたい|住みたい|探して|お願い/.test(msg)) return "desire";
    if (/決め|申込|契約|する！|します！|内見/.test(msg)) return "decision";
    if (/ありがとう|嬉しい|良かった|最高|よかった|助かった|😊|💕|❤|🎉/.test(msg)) return "positive";
    if (/難しい|厳しい|やめ|諦め|無理|キャンセル|やっぱり/.test(msg)) return "negative";
    return "chat";
  })();

  if (!customerMessage || !sentReply) {
    return NextResponse.json(
      { ok: false, error: "customerMessage and sentReply required" },
      { status: 400 }
    );
  }

  // ★ aiDraftなしで☆つき保存の場合（別セッションからの☆）→ 既存レコードを探してPATCHに転換
  // 同じ sent_reply + customer_message のレコードが既にあれば、そちらに is_starred を付ける。
  // これにより「AI生成→修正→送信」時に保存された aiDraft 付きレコードが正しく☆される。
  if (isStarred && !aiDraft) {
    // sent_replyのみで検索（customer_messageは連続メッセージ連結により不一致になる場合がある）
    // conversation_id でも絞り込む（別会話の同一 sent_reply レコードに☆が付く混線を防止）
    let starQuery = supabase
      .from("ai_reply_examples")
      .select("id, conversation_state, customer_message, sent_reply, ai_draft, was_ai_modified, is_starred, entry_source")
      .eq("sent_reply", sentReply);
    if (conversationId) {
      starQuery = starQuery.eq("conversation_id", conversationId);
    }
    const { data: existingRecord } = await starQuery
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existingRecord && !existingRecord.is_starred) {
      // 既存レコードを☆に更新してPATH相当の分析を実行
      await supabase.from("ai_reply_examples").update({ is_starred: true }).eq("id", existingRecord.id);
      // 🚫 バッチ☆はLLM分析をスキップ（コスト暴発防止）
      if (isAutoStar) {
        return NextResponse.json({ ok: true, id: existingRecord.id, merged: true, skippedAnalysis: true });
      }
      // 🚫 AIX由来は通常返信ナレッジへの学習をスキップ（analyze-diffs⑥AIXパスで別途処理）
      if ((existingRecord.entry_source as string | null) === "aix_action") {
        return NextResponse.json({ ok: true, id: existingRecord.id, merged: true, skippedAnalysis: true });
      }
      // 2026-11-28 作業員L（統括役の決め・申込以降を学びに使わない）: 検索の外（rag_excluded）の手本は☆でも学びに使わない（PATCH の☆の道と同じ）
      if ((existingRecord.entry_source as string | null) === RAG_EXCLUDED_ENTRY_SOURCE) {
        return NextResponse.json({ ok: true, id: existingRecord.id, merged: true, skippedAnalysis: true, reason: "rag_excluded" });
      }
      const existConvState = existingRecord.conversation_state as string;
      const existSentReply = existingRecord.sent_reply as string;
      const existCustMsg   = existingRecord.customer_message as string;
      const existAiDraft   = existingRecord.ai_draft as string | null;
      // after()化: ☆フラグ更新（最低限の保存）は完了済みのため、Sonnet分析チェーンは
      // レスポンス返却後に実行（タブが閉じられても学習が完走する）
      after(async () => {
        const jobs: Promise<void>[] = [
          analyzeAndSaveKnowledge(existingRecord.id, existConvState, existCustMsg, existSentReply, true),
          extractAndSavePhrases(existConvState, existSentReply, true),
        ];
        if (existAiDraft) {
          const mergeSim = textSimilarity(existAiDraft.trim(), existSentReply.trim());
          jobs.push(analyzeDiff(existingRecord.id, existConvState, existCustMsg, existAiDraft, existSentReply, mergeSim));
        }
        // PATCHパスとの対称性: ☆マージパスでも was_ai_modified=true の場合は learnFromModifiedExample を実行
        if (existAiDraft && (existingRecord.was_ai_modified as boolean)) {
          jobs.push(
            learnFromModifiedExample({
              exampleId: existingRecord.id as string,
              aiDraft: existAiDraft,
              sentReply: existSentReply,
              conversationState: existConvState,
              customerMessage: existCustMsg,
            })
              .then(() => undefined)
              .catch((e) => console.error("[save-reply-example] auto-knowledge failed:", e))
          );
        }
        await Promise.all(jobs);
        // ☆マージ分析後に diff_analyzed_at を更新 → cronの二重処理を防止
        await supabase.from("ai_reply_examples")
          .update({ diff_analyzed_at: new Date().toISOString() })
          .eq("id", existingRecord.id);
      });
      return NextResponse.json({ ok: true, id: existingRecord.id, merged: true });
    }
    // 既存なし → 通常通り新規作成
  }

  // ─── 冪等ガード: 同一 conversation_id + sent_at + sent_reply は重複保存しない ───
  // クライアントのリトライ・二重送信で同じレコードが複数INSERTされ、
  // Haiku分析チェーンが再実行されるのを防ぐ（DBにユニーク制約がないためアプリ側で担保）
  if (conversationId && sentAt) {
    const { data: dup } = await supabase
      .from("ai_reply_examples")
      .select("id, conversation_state")
      .eq("conversation_id", conversationId)
      .eq("sent_at", sentAt)
      .eq("sent_reply", sentReply)
      .limit(1)
      .maybeSingle();
    if (dup) {
      return NextResponse.json({ ok: true, id: dup.id, duplicate: true, conversation_state: dup.conversation_state });
    }
  }

  // ④ state が未指定または "auto" の場合は自動判定 → 常に新5段階に正規化して保存
  const rawResolved = !rawState || rawState === "auto"
    ? await autoClassifyState(customerMessage, sentReply)
    : rawState;
  // skipNormalize=true の場合（AixModal側で既に正規化済み）はノーマライズをスキップ
  const conversationState = skipNormalize ? rawResolved : (STATE_NORMALIZE[rawResolved] ?? rawResolved);

  // ─── カレンダー処理の種別判定 ───
  // AIX estimate_sheet / property_send（サブキー付き含む）は約束の「履行」送信なので、
  // 新規カレンダー登録（detectAndCreateCalendarEvent）ではなく既存未完了イベントの消込を行う
  const aixActionStr = typeof aix_action === "string" ? aix_action : "";
  const fulfillmentEventType: "estimate_sheet" | "property_send" | null =
    entry_source === "aix_action" && aixActionStr.startsWith("estimate_sheet")
      ? "estimate_sheet"
      : entry_source === "aix_action" &&
          (aixActionStr.startsWith("property_send") || aixActionStr.startsWith("property_recommendation"))
        ? "property_send"
        : null;
  // 2026-09-15 竹内（隼斗事例）: 待ち合わせは送信直後に画面が日付・時刻・物件・住所で内覧の予定を作り、内覧方法を入れてもらう（page.tsx）。
  //   内覧日調整は候補日時の提示で約束ではない（「9/18(金) 10:30〜11:30 17:00〜18:30 ご案内可能です」で 10:30 の内覧の予定ができ、空き枠も埋めていた）。
  //   → この2つは送信文からの自動登録をしない
  const skipCalendarDetect = entry_source === "aix_action" && (aixActionStr.startsWith("meeting_place") || aixActionStr.startsWith("viewing_invite"));

  // ─── 2026-10-09 RAG の入口の歯止め（竹内さん承認）: 返信の手本が AIX の番の文・申込以降の中身なら検索の外（rag_excluded）で保存 ───
  //   判定は rag-garbage.ts ragIntakeExcludeReason（純関数）。申込以降の期間は deal_outcomes（applied_at〜ended_at）。戻す: RAG_INTAKE_GUARD=off
  const ragExcludeFor = async (text: string): Promise<string | null> => {
    if (!ragIntakeGuardEnabled() || entry_source === "aix_action") return null;
    let windows: Array<{ applied_at: string | null; ended_at: string | null }> = [];
    if (conversationId && POST_APPLY_TEXT_RE.test(text)) {
      const { data: outs } = await supabase.from("deal_outcomes").select("applied_at, ended_at").eq("conversation_id", conversationId).not("applied_at", "is", null);
      windows = (outs ?? []) as typeof windows;
    }
    return ragIntakeExcludeReason({ entrySource: "line_reply", sentReply: text, inPostApplyWindow: inApplyWindow(windows, sentAt ?? new Date().toISOString()) });
  };

  // ─── 分割送信マージ: 90秒以内に同じcustomerMessageで送ったものは1レコードに結合 ───
  // LINEでは1つの返信を複数メッセージに分けて送ることが多い。別レコードにすると
  // RAGが断片的な文のみ参照してしまうため、1つの完全な返信として結合して保存する。
  const ninetySecondsAgo = new Date(Date.now() - 90 * 1000).toISOString();
  // conversation_id で絞り込む（定型 customer_message「（初回連絡）」等での別顧客データ混線を防止）
  let splitQuery = supabase
    .from("ai_reply_examples")
    .select("id, sent_reply, ai_draft")
    .eq("customer_message", customerMessage)
    .eq("conversation_state", conversationState)
    .gte("created_at", ninetySecondsAgo);
  if (conversationId) {
    splitQuery = splitQuery.eq("conversation_id", conversationId);
  } else {
    // conversationId 未指定の保存は conversation_id が null のレコードのみマージ対象
    splitQuery = splitQuery.is("conversation_id", null);
  }
  const { data: splitCandidate } = await splitQuery
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (splitCandidate) {
    // 冪等ガード: 同一 sentReply が既にレコードに含まれる場合（リトライ・二重送信）は
    // 再結合しない（同じ文が2回連結されて sent_reply が汚染されるのを防止）
    const candidateReply = splitCandidate.sent_reply as string;
    if (candidateReply === sentReply || candidateReply.endsWith("\n" + sentReply)) {
      if (isStarred) {
        await supabase.from("ai_reply_examples").update({ is_starred: true }).eq("id", splitCandidate.id);
      }
      return NextResponse.json({ ok: true, id: splitCandidate.id, duplicate: true });
    }
    const mergedReply = splitCandidate.sent_reply + "\n" + sentReply;
    const mergedEmbeddingInput = previousStaffMessage
      ? `${conversationState}: [前返信]${previousStaffMessage.slice(0, 100)} [顧客]${customerMessage}`
      : `${conversationState}: ${customerMessage}`;
    // 2026-11-28 作業員L（統括役の決め・申込以降を学びに使わない）: 検索の外（rag_excluded）の判定を埋め込みの前に。外になる行は埋め込まない（OpenAI にも embedding_cache にも出さない）
    const mergedExclude = await ragExcludeFor(mergedReply);
    const mergedEmbedding = mergedExclude ? null : await generateEmbedding(mergedEmbeddingInput);
    const updatePayload: Record<string, unknown> = { sent_reply: mergedReply };
    if (mergedEmbedding) updatePayload.embedding = JSON.stringify(mergedEmbedding);
    // RAG の入口の歯止め: 結合後の文で見る（1通目は約束・2通目が物件カード等の分割送信）。line_reply の行だけ付け替える
    {
      if (mergedExclude) {
        const { count } = await supabase.from("ai_reply_examples").select("id", { count: "exact", head: true }).eq("id", splitCandidate.id).eq("entry_source", "line_reply");
        if (count) { updatePayload.entry_source = RAG_EXCLUDED_ENTRY_SOURCE; console.info(JSON.stringify({ tag: "rag-intake:excluded", reason: mergedExclude, id: splitCandidate.id, merged: true })); }
      }
    }
    if (isStarred) updatePayload.is_starred = true;
    await supabase.from("ai_reply_examples").update(updatePayload).eq("id", splitCandidate.id);

    // A01: マージパスでも RLHF フィードバックを発火（分割送信でループが止まるのを防止）
    // splitCandidate.ai_draft（1通目保存時の ai_draft）と mergedReply を比較して判定
    if (conversationId) {
      const candidateAiDraft = (splitCandidate.ai_draft as string | null) ?? aiDraft ?? null;
      if (candidateAiDraft) {
        const mergedSim = textSimilarity(candidateAiDraft.trim(), mergedReply.trim());
        // RLHF精密化: ナレッジ単位でcorrect/wrongを判定（await必須: マージパスは直後にreturnするため）
        await preciseKnowledgeFeedback(conversationId, "generate_reply", candidateAiDraft, mergedReply, mergedSim);
        await preciseKnowledgeFeedback(conversationId, "aix_action",     candidateAiDraft, mergedReply, mergedSim);
      }
      // aix_generate_log: 送信確認（after: returnの後でも完走する）
      after(async () => {
        const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
        await supabase.from("aix_generate_log")
          .update({ status: "used" })
          .eq("conversation_id", conversationId)
          .eq("status", "generated")
          .gte("generated_at", thirtyMinAgo);
      });
    }

    // カレンダー: マージパス（分割送信2通目）でも登録/消込を行う
    // （見積書カバーレター等、2通目にのみ約束文が含まれるケースが早期returnで落ちるのを防止）
    if (conversationId) {
      if (fulfillmentEventType) {
        after(() => markCalendarEventsDone(conversationId, fulfillmentEventType).catch((e) =>
          console.error("[save-reply-example] calendar mark-done failed:", e)));
        after(() => markRelatedDailyTasksDone(conversationId, fulfillmentEventType));
      } else if (!skipCalendarDetect) {
        after(() => detectAndCreateCalendarEvent({
          sentReply,
          conversationId,
          sentAt: typeof sentAt === "string" ? sentAt : undefined,
        }).catch((e) => console.error("[save-reply-example] calendar detect failed:", e)));
      }
    }

    return NextResponse.json({ ok: true, id: splitCandidate.id, merged: true });
  }

  // 90%以上 → AIをほぼそのまま使った
  // 30〜90% → 何らかの修正あり（軽微〜大幅・すべて差分学習の対象）
  // 30%未満 → ほぼ書き直し（日本語では助詞等で sim < 0.05 はほぼ達成不可能なため閾値を0.3に修正）
  const sim = aiDraft ? textSimilarity(aiDraft.trim(), sentReply.trim()) : 0;
  const wasAiUsed    = !!aiDraft && aiDraft.trim().length > 0 && sim >= 0.9;
  // 分割送信判定: 送信文が aiDraft の 40%未満 かつ 類似度 50%以上 → 分割送信の可能性が高いためスキップ
  // （「意図的な短縮編集」との誤判定を防ぐため閾値を緩め、100%一致短縮のみ誤判定しないよう調整済み）
  const likelySplit  = !!aiDraft && sentReply.trim().length < aiDraft.trim().length * 0.4 && sim >= 0.5;
  const wasAiModified = !!aiDraft && aiDraft.trim().length > 0 && sim >= 0.3 && sim < 0.9 && !likelySplit;

  // RLHF: 仮説検証フィードバック（conversationId + aiDraft がある場合のみ）
  // sim>=0.65（軽微修正含む）→ correct、5〜65%修正 → wrong
  // 改善④: sim<0.3（ほぼ書き直し）も wrong として登録（AI案が捨てられた = 強い負のシグナル）
  // after()でVercelがレスポンス後にキャンセルするのを防ぐ
  const isFullRewrite = !!aiDraft && aiDraft.trim().length > 0 && sim < 0.3;
  // RLHF精密化: 意味のある操作があった場合のみ実行（likelySplit はフィードバック対象外）
  if (conversationId && aiDraft && (wasAiUsed || wasAiModified || isFullRewrite)) {
    after(async () => {
      await preciseKnowledgeFeedback(conversationId, "generate_reply", aiDraft, sentReply, sim);
      await preciseKnowledgeFeedback(conversationId, "aix_action",     aiDraft, sentReply, sim);
    });
  }

  // 中3: スタッフが修正した場合、AI文案に注入されていたのに消されたフレーズ/パターンの importance を減衰
  // 改善④: 完全書き直し（isFullRewrite）時も注入ナレッジは全て捨てられたとみなして減衰対象にする
  // （fire-and-forget: after() でレスポンス返却後に実行し保存処理を遅延させない）
  if (conversationId && aiDraft && (wasAiModified || isFullRewrite)) {
    after(() => decayRemovedKnowledge(conversationId, aiDraft, sentReply));
  }

  // AIXズレ自動検出: スタッフがAI生成文を修正して送信した場合、日付・時刻・数値・大幅書き換えの
  // ズレを検出して aix_feature_suggestions(alignment_fix) に自動登録（AI提案タブ経由の改善フロー）
  // isAutoStar（バッチ経由）は過去データの一括流入でノイズ起票になるため対象外
  if (aiDraft && (wasAiModified || isFullRewrite) && !isAutoStar) {
    after(() =>
      registerAlignmentFix({
        aixType: conversationState,
        aiDraft,
        sentReply,
        sim,
        conversationId: conversationId || null,
      })
    );
  }

  // 埋め込み生成（バックグラウンドで並列実行・失敗してもINSERTは続行）
  // [画像][動画]メッセージはテキスト意味がないのでsentReplyをembeddingの主成分にする
  const isImageMsg = customerMessage === "[画像]" || customerMessage === "[動画]" || !customerMessage.trim();
  // 前のスタッフ返信をコンテキストに含めると「わかりました」等の汎用返答でも文脈が特定できる
  const embeddingInput = isImageMsg
    ? `${conversationState}: [画像受信への返信] ${sentReply.slice(0, 300)}`
    : previousStaffMessage
      ? `${conversationState}: [前返信]${previousStaffMessage.slice(0, 100)} [顧客]${customerMessage}`
      : `${conversationState}: ${customerMessage}`;
  // 2026-11-28 作業員L（統括役の決め・申込以降を学びに使わない）: 検索の外（rag_excluded）の判定を埋め込みの前に動かした。外になる行は埋め込まない（OpenAI にも embedding_cache にも出さない）
  const ragExcludeReason = await ragExcludeFor(sentReply);
  const embeddingPromise = ragExcludeReason ? Promise.resolve(null) : generateEmbedding(embeddingInput);

  // 各ピッカー: 変更されたコンポーネントを reply_angle に記録（analyze-diffs が固有情報スキップを精密化）
  // アクション別の固有情報パーツ（日時・物件名等 — 変化しても学習不要）
  const FIXED_INFO_BY_STATE: Record<string, Set<string>> = {
    property_send:   new Set(["vacating", "calendar"]),
    viewing_invite:  new Set(["dates"]),
    application_push: new Set(["property"]),
  };
  const aiComponentsObj = aiComponents && typeof aiComponents === "object" ? aiComponents as Record<string, string> : null;
  if (aiComponentsObj && wasAiModified && !replyAngle) {
    const FIXED_INFO = FIXED_INFO_BY_STATE[conversationState as string] ?? new Set(["dates", "calendar", "vacating"]);
    const changedWithType: string[] = [];
    const sentNorm = (sentReply as string).replace(/\s+/g, "");
    for (const [key, val] of Object.entries(aiComponentsObj)) {
      if (FIXED_INFO.has(key) || !val || (val as string).length < 5) continue;
      const compNorm = (val as string).replace(/\s+/g, "");
      const probe = compNorm.slice(0, 15);
      if (!sentNorm.includes(probe)) {
        // パターン変化 or 文字変化を分類して記録
        const changeType = detectComponentChangeType(compNorm, sentNorm);
        changedWithType.push(`${key}(${changeType})`);
      }
    }
    if (changedWithType.length > 0) replyAngle = `component_diff:${changedWithType.join(",")}`;
  }

  // 無修正送信（AIドラフトをそのまま採用）は挿入時に自動スター
  const autoStarred = wasAiUsed === true && wasAiModified === false ? true : false;
  // ragExcludeReason は埋め込みの前（上）で決めた
  if (ragExcludeReason) console.info(JSON.stringify({ tag: "rag-intake:excluded", reason: ragExcludeReason, conversationId: conversationId ?? null }));

  // 2026-10-14 区切り1（記録の穴）: 画面から tpo_debug が来なかった時は、会話の ai_draft_check が同じ番（下書きの hash・お客様の発言の hash）の時だけそれを使う
  //   （画面の checkResult は会話の切り替え・復元・スパークル等で無くなる＝送った例の 6 割に生成の記録が無かった）。戻す TPO_DEBUG_SERVER_FALLBACK=off
  let tpoDebugBody: Record<string, unknown> | null = body.tpoDebug && typeof body.tpoDebug === "object" ? body.tpoDebug : null;
  let tpoDebugSource: "page" | "server_draft_hash" | "server_context_hash" | null = tpoDebugBody ? "page" : null;
  if (!tpoDebugBody && conversationId && entry_source !== "aix_action" && tpoDebugFallbackEnabled()) {
    try {
      const { data: convChk } = await supabase.from("conversations").select("ai_draft_check").eq("id", conversationId).maybeSingle();
      const pick = pickServerTpoDebug((convChk as { ai_draft_check?: unknown } | null)?.ai_draft_check, { aiDraft: aiDraftIn ?? null, customerMessage: customerMessageIn ?? null });
      if (pick) { tpoDebugBody = pick.tpo; tpoDebugSource = pick.by === "draft_hash" ? "server_draft_hash" : "server_context_hash"; }
    } catch (e) {
      console.warn("[save-reply-example] tpo_debug の補い（ai_draft_check）に失敗:", e instanceof Error ? e.message : e);
    }
  }
  // 2026-12-10 作業員F（記録だけ）: AIX の文の番は送った時点のブレインの判断を軽く残す（tpo-debug-fallback.pickAixBrainSnapshot）
  let aixBrain: AixBrainSnapshot | null = null;
  if (!tpoDebugBody && conversationId && entry_source === "aix_action" && aixExampleBrainSnapshotEnabled()) {
    try {
      const { data: convMeta } = await supabase.from("conversations").select("suggested_aix_meta, last_brain_meta").eq("id", conversationId).maybeSingle();
      const cm = convMeta as { suggested_aix_meta?: unknown; last_brain_meta?: unknown } | null;
      aixBrain = pickAixBrainSnapshot(cm?.suggested_aix_meta, cm?.last_brain_meta);
    } catch (e) {
      console.warn("[save-reply-example] AIX の番のブレインの控えに失敗:", e instanceof Error ? e.message : e);
    }
  }
  // 2026-11-20 作業員L（統括役の頼み・台帳 #373 と同じ形）: 11/20 に「save-reply-example error: Empty or invalid json」が3回（16:50 JST・同じ送信の再試行）。
  //   どこかの欄（画面から来る tpoDebug・ai_components・本文）に絵文字の片割れ（対の無いサロゲート）か \u0000 が入ると、PostgREST が本文ごと断り手本が残らない。
  //   書く直前に壊れる文字だけ取り除く（db-json-sanitize・正しい絵文字は1文字も消えない）。直した欄はログに出す（次に出所を特定できる）。戻す EXAMPLE_DB_JSON_GUARD=off
  const exampleRow = {
        conversation_state: conversationState,
        customer_message: customerMessage,
        sent_reply: sentReply,
        ai_draft: aiDraft || null,
        was_ai_used: wasAiUsed,
        was_ai_modified: wasAiModified,
        is_starred: isStarred ?? autoStarred,
        reply_angle: replyAngle || null,
        conversation_id: conversationId || null,
        sent_at: sentAt ?? new Date().toISOString(),
        ai_components: aiComponentsObj || null,
        template_id: templateId || null,
        is_full_rewrite: isFullRewrite,
        ai_similarity: aiDraft ? sim : null,
        // entry_source は whitelist 検証（'line_reply' | 'aix_action' のみ）。
        // 任意文字列を通すと typo 由来の第3の値が .eq('entry_source','line_reply') フィルタから漏れるため入口で正規化する
        // 2026-10-09: 返信の手本が AIX の番の文・申込以降の中身なら rag_excluded（検索の外・理由は reply_context_snapshot.rag_excluded_reason）
        entry_source: entry_source === "aix_action" ? "aix_action" : ragExcludeReason ? RAG_EXCLUDED_ENTRY_SOURCE : "line_reply",
        aix_action: typeof aix_action === "string" && aix_action ? aix_action : null,
        customer_intent: customerIntent,
        // 2026-09-09 Fable5 往復文脈スナップショット（migrate-schema: reply_context_snapshot JSONB）
        // 2026-09-09 Fable5 みく事例: 送信文側の stance_sent_lite をマージ（was_ai_modified=false は stance_draft と同値なので draft をコピー）。
        //   pair/hedge は snapshot から再構築できないため pair 非依存の軽量版のみ（締め種別・ヘッジ種別・復唱率・絵文字・字数）。新カラム不要（JSONB）
        reply_context_snapshot: (() => {
          const base0: Record<string, unknown> | null = tpoDebugBody ? { ...tpoDebugBody, ...(tpoDebugSource && tpoDebugSource !== "page" ? { tpo_source: tpoDebugSource } : {}) } : aixBrain ? { aix_brain: aixBrain } : null;
          const base = ragExcludeReason ? { ...(base0 ?? {}), rag_excluded_reason: ragExcludeReason } : base0;
          if (!sentReply?.trim()) return base;
          try {
            const lite = wasAiModified === false && base?.stance_draft
              ? base.stance_draft
              : computeStanceLite(sentReply, customerMessage ?? "");
            return { ...(base ?? {}), stance_sent_lite: lite };
          } catch { return base; }
        })(),
      };
  let exampleRowSafe = exampleRow;
  if (exampleDbGuardOn()) {
    const safe = sanitizeJsonForDb(exampleRow);
    if (safe.fixed) console.warn(JSON.stringify({ tag: "save-reply-example:json-fixed", conversationId: conversationId ?? null, ...safe.fix }));
    exampleRowSafe = safe.value;
  }
  const [embedding, insertResult] = await Promise.all([
    embeddingPromise,
    supabase
      .from("ai_reply_examples")
      .insert(exampleRowSafe)
      .select("id")
      .single(),
  ]);

  const { data, error } = insertResult;

  // 埋め込みが取得できた場合のみ更新（fire-and-forget）
  if (data?.id && embedding) {
    // 2026-09-14: supabase-js の問い合わせは then（await）されるまで送信されない。旧は then が無く、この保存は実行されていなかった
    //   （埋め込みは後から補完処理が埋めていたので実害は小さい。保存直後の検索に間に合うよう、ここで確実に送る）
    void supabase.from("ai_reply_examples")
      .update({ embedding: JSON.stringify(embedding) })
      .eq("id", data.id)
      .then(({ error: embErr }) => { if (embErr) console.warn("save-reply-example embedding update failed:", embErr.message); }, () => {});
  }

  if (error) {
    console.error("save-reply-example error:", error.message);
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  // 学習トリガー判定
  // ⭐ 手動インポート or 手動☆ → 深層分析 + フレーズ抽出
  // AI文案をそのまま使用（wasAiUsed）→ フレーズ抽出のみ（自己強化防止: 深層分析は行わない）
  // AI文案を修正して送った → 差分学習のみ（修正内容が最良の教師信号）
  const effectiveStarred = isStarred === true;
  // 完全書き直し（isFullRewrite）はスタッフの手書き文=最強の正解シグナル → 深層分析する
  let shouldDeepAnalyze = effectiveStarred || !aiDraft || isFullRewrite;
  let shouldExtractPhrases = shouldDeepAnalyze || wasAiModified || wasAiUsed;
  // 🚫 AI自己強化ループ防止: AI文をそのまま送信（wasAiUsed && !wasAiModified）した場合は
  // ☆有無に関わらず深層分析・フレーズ抽出を行わない（AIが書いた文をお手本として学習する循環を遮断）
  if (wasAiUsed && !wasAiModified) {
    shouldDeepAnalyze = false;
    shouldExtractPhrases = false;
  }
  // 🚫 バッチ経由（isAutoStar）はLLM分析チェーンを全て抑止（コスト暴発防止）
  if (isAutoStar) {
    shouldDeepAnalyze = false;
    shouldExtractPhrases = false;
  }
  // 🚫 AIX由来は通常返信ナレッジへの学習をスキップ（phrase_dictionary/ai_reply_knowledge への混入防止）
  // AIXの差分は analyze-diffs⑥AIXパスで aix_action 専用の ai_feedback_items として別途処理される
  if (entry_source === "aix_action") {
    shouldDeepAnalyze = false;
    shouldExtractPhrases = false;
  }
  // 2026-10-09 RAG の入口の歯止め: 検索の外にした手本（AIX の番の文・申込以降の中身）からはナレッジ・フレーズも作らない
  //   （監査: 申込以降の手本から作られたナレッジ 202行・物件カードのフレーズが返信の枠に出ていた）
  if (ragExcludeReason) {
    shouldDeepAnalyze = false;
    shouldExtractPhrases = false;
  }

  // after()化: ai_reply_examples の INSERT（最低限の保存）は上で完了済み。
  // Sonnet/Haiku 分析チェーン（タグ・カテゴリ付与等の後処理）はレスポンス返却後に実行し、
  // スタッフがタブを閉じても Vercel Function が分析を完走できるようにする
  if ((shouldDeepAnalyze || shouldExtractPhrases || (isFullRewrite && !!aiDraft && !ragExcludeReason)) && data?.id) {
    const savedId = data.id as string;
    after(async () => {
      const analysisJobs: Promise<void>[] = [];
      if (shouldDeepAnalyze) {
        analysisJobs.push(analyzeAndSaveKnowledge(savedId, conversationState, customerMessage, sentReply, effectiveStarred));
      }
      if (shouldExtractPhrases) {
        analysisJobs.push(extractAndSavePhrases(conversationState, sentReply, effectiveStarred));
      }
      // ② isFullRewrite: AI文案が完全に捨てられた = 最重要失敗ケース → 対比学習で「なぜ外したか」を抽出
      if (isFullRewrite && aiDraft && !ragExcludeReason) {   // 検索の外の手本（AIX の番の文等）は対比学習もしない
        analysisJobs.push(analyzeDiff(savedId, conversationState, customerMessage, aiDraft, sentReply, sim));
      }
      await Promise.all(analysisJobs);
    });
  }

  // aix_generate_log: 送信確認（このconversationIdの直近30分の生成ログをusedに更新）
  if (conversationId && data?.id) {
    after(async () => {
      const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      await supabase.from("aix_generate_log")
        .update({ status: "used" })
        .eq("conversation_id", conversationId)
        .eq("status", "generated")
        .gte("generated_at", thirtyMinAgo);
    });
  }

  // カレンダー自動登録: 約束（明日確認等）が含まれる返信をcalendar_eventsへ自動追加
  // AIX estimate_sheet / property_send は約束の「履行」送信 → 新規登録せず未完了イベントを消込
  if (conversationId && sentReply) {
    if (fulfillmentEventType) {
      after(() => markCalendarEventsDone(conversationId, fulfillmentEventType).catch((e) =>
        console.error("[save-reply-example] calendar mark-done failed:", e)));
      after(() => markRelatedDailyTasksDone(conversationId, fulfillmentEventType));
    } else if (!skipCalendarDetect) {
      after(() => detectAndCreateCalendarEvent({
        sentReply,
        conversationId,
        sentAt: typeof sentAt === "string" ? sentAt : undefined,
      }).catch((e) => console.error("[save-reply-example] calendar detect failed:", e)));
    }
  }

  return NextResponse.json({ ok: true, id: data?.id, conversation_state: conversationState });
}
