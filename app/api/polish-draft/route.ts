import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { supabase } from "@/app/lib/supabase-server";
import { GENERATION_SYSTEM } from "@/app/lib/line-reply-prompts";
import { isUsableExampleText, fixExampleWeekdays } from "@/app/lib/example-hygiene";
import { normalizeBannedPhrasing } from "@/app/lib/banned-phrasing";
import { sanOf } from "@/app/lib/call-name-pick";
import { timeWordsLedgerOn, buildTimeWordsLedger, nowFloorLine } from "@/app/lib/time-words-ledger";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY?.replace(/\s/g, ""), defaultHeaders: { "anthropic-beta": "prompt-caching-2024-07-31" } });

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  let body: {
    draft: string;
    customer_name?: string;
    recent_messages?: Array<{ sender: string; text: string; createdAt?: string }>;
    conversation_status?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "不正なJSONです" }, { status: 400 });
  }
  const { draft, customer_name, recent_messages, conversation_status } = body;

  if (!draft?.trim()) {
    return NextResponse.json({ ok: false, error: "draft required" }, { status: 400 });
  }

  // 2026-10-20 竹内さん（P1 979a4c55・ayaka→🎀）: 絵文字・記号・数字だけの名前（LINE の表示名）は「〇〇さん」にしない（画面は会話の呼び名を渡す）
  const firstToken = (customer_name ?? "").split(/[ 　]/)[0];
  const name = sanOf(firstToken) || "お客様";

  // 全プロンプト・実例を並列取得
  const [
    { data: promptRows },
    { data: examples },
    { data: knowledge },
  ] = await Promise.all([
    // generation_system / reply_content_rules / smora_quick_patterns / real_estate_rules
    supabase
      .from("ai_prompts")
      .select("key, content")
      .in("key", ["generation_system", "reply_content_rules", "smora_quick_patterns", "real_estate_rules"]),
    // ☆付き実例（会話フェーズに合わせて取得）
    supabase
      .from("ai_reply_examples")
      .select("sent_reply")
      .eq("is_starred", true)
      .in("conversation_state", conversation_status
        ? [conversation_status, "proposing"]
        : ["proposing", "property_recommendation", "hearing"])
      .order("created_at", { ascending: false })
      .limit(6),
    // 差分学習ルール（importance高いもの・rejected=検証で棄却済みは除外）
    supabase
      .from("ai_reply_knowledge")
      .select("title, content")
      .ilike("title", "%差分学習%")
      .gte("importance", 7)
      .neq("hypothesis_status", "rejected")
      .order("created_at", { ascending: false })
      .limit(8),
  ]);

  const promptMap: Record<string, string> = {};
  for (const row of promptRows ?? []) {
    promptMap[row.key as string] = row.content as string;
  }

  // DB障害・ai_prompts未登録時もスモラ文体ルールが消えないようコード側の GENERATION_SYSTEM にフォールバック
  const styleGuide       = promptMap["generation_system"]    ?? GENERATION_SYSTEM;
  const replyRules       = promptMap["reply_content_rules"]  ?? "";
  const quickPatterns    = promptMap["smora_quick_patterns"] ?? "";
  const realEstateRules  = promptMap["real_estate_rules"]    ?? "";

  // 2026-09-11 データ衛生: 生成失敗文・テスト送信は正解例にしない（読む側で除外）
  const usableExamples = ((examples ?? []) as { sent_reply: string }[]).filter((r) => isUsableExampleText(r.sent_reply));
  const examplesText = usableExamples.length > 0
    ? "【⭐ スモラの実際の返信例（文体・テンポ・言い回しをこれに合わせる）】\n" +
      usableExamples
        .map((r, i) => `[例${i + 1}]\n${fixExampleWeekdays(normalizeBannedPhrasing(r.sent_reply ?? "").text)}`)
        .join("\n\n")
    : "";

  const knowledgeText = (knowledge ?? []).length > 0
    ? "【🔴 過去の修正パターン（必ず守る）】\n" +
      (knowledge as { title: string; content: string }[])
        .map((r) => `・${r.title}: ${r.content}`)
        .join("\n")
    : "";

  const recentHistory = (recent_messages ?? [])
    .filter((m) => m.text && m.text !== "[画像]" && m.text !== "[動画]")
    .slice(-10)
    .map((m) => `${m.sender === "customer" ? "お客様" : "スモラ"}: ${m.text}`)
    .join("\n");

  // 2026-12-10 作業員L2（竹内さん「日付把握していない等も含めて根本的な部分の土台」・PROMPT_TIME_WORDS_LEDGER・既定 off）: 書き直す LLM に今日が無く履歴にも日付が無い（aya ae321772 の最終チェックの書き直しと同じ穴）→ 【現在時刻】と時の言葉の発言日を足す（time-words-ledger.ts）
  const timeFloorNote = timeWordsLedgerOn()
    ? `\n\n${nowFloorLine(Date.now())}${buildTimeWordsLedger((recent_messages ?? []).map((m) => ({ sender: m.sender, text: m.text, createdAt: m.createdAt ?? null })), Date.now())}`
    : "";

  // キャッシュ分離: styleGuide+DB静的ルール+タスク指示（全顧客共通）→ 静的ブロック
  // knowledge/examples（動的DB取得）と name（顧客固有）→ 動的ブロック or user メッセージ
  const staticSystem = [
    styleGuide,
    replyRules      ? `\n\n${replyRules}`      : "",
    realEstateRules ? `\n\n${realEstateRules}` : "",
    quickPatterns   ? `\n\n${quickPatterns}`   : "",
    `

【今回のタスク — 文章の整形・改善】
以下の「元の文章」を、上記スモラスタイルのルール・実例・修正パターンに従って整えてください。

【厳守ルール】
・元の文章に含まれる事実・情報・数字は一切変えない（正しい情報として扱う）
・物件名・金額・日付・物件番号などの具体的な値はそのまま使う
・文体・表現・感嘆符・言い回しのみスモラスタイルに修正する
・新しい文を追加しない（元の文章にない情報・話題・文を足すのは絶対禁止）
・文の順序を変えない（元の文章の並びのまま整える）
・絵文字は元の文章にあるものを維持する（新しい絵文字を追加しない・元の絵文字を勝手に削除しない）
・LINE向けのため長くしない（整形後の文字数は元の文章の±20%以内に収める）
・整形後の文章のみ出力（説明・コメント・前置きは一切不要）`,
  ].join("");

  const dynamicSystemParts = [
    knowledgeText ? `\n\n${knowledgeText}` : "",
    examplesText  ? `\n\n${examplesText}`  : "",
  ].join("");

  type TextBlock = { type: "text"; text: string; cache_control?: { type: "ephemeral"; ttl?: "5m" | "1h" } };
  const systemBlocks: TextBlock[] = [
    { type: "text", text: staticSystem, cache_control: { type: "ephemeral", ttl: "1h" } },
  ];
  if (dynamicSystemParts) systemBlocks.push({ type: "text", text: dynamicSystemParts });

  // name はキャッシュされる static ブロックから外して user メッセージに移動
  const userMsg = `お客様名は「${name}」を使ってください。\n\n元の文章（この情報をそのまま使って整えてください）:\n${draft}${recentHistory ? `\n\n【直近の会話履歴（流れを踏まえて整形すること）】\n${recentHistory}` : ""}${timeFloorNote}`;

  try {
    const message = await client.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 1024,
      thinking: { type: "disabled" }, // 2026-09-14: 省略すると思考が出力の枠を使い、整えた下書きが途中で切れる
      system: systemBlocks,
      messages: [{ role: "user", content: userMsg }],
    });

    // テキストブロックを探して抽出（先頭ブロックがtext以外でも取りこぼさない）
    const textBlock = message.content.find(
      (b): b is Extract<typeof message.content[number], { type: "text" }> => b.type === "text",
    );
    // 2026-09-12 竹内方針E: 出力にも生成と同じ決定論置換（すぐに除去・承知→かしこまりました・単独の承りました）
    const polished = normalizeBannedPhrasing(textBlock ? textBlock.text.trim() : draft).text;
    return NextResponse.json({ ok: true, polished });
  } catch (err) {
    return NextResponse.json({ ok: false, error: String(err) }, { status: 500 });
  }
}
