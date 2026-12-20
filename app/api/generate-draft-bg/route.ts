import { serverSupabaseKey } from "@/app/lib/supabase-server-key";
import { manYen } from "@/app/lib/man-yen";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { DRAFT_SKIP_STATUSES } from "@/app/lib/conversation-status";
import { loadPostApplyFacts, postApplyDraftSkip, parallelSecondActive } from "@/app/lib/post-apply";
import { PARALLEL_STATUSES, parallelSecondEnabled, effectiveStatusForParallel } from "@/app/lib/parallel-second";
import { MSG_SEP } from "@/app/lib/reply-context";
import { stripStreamTrailers } from "@/app/lib/draft-text";

export const maxDuration = 60;

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    serverSupabaseKey()!,
  );
}

// スキップ対象ステータスは conversation-status.ts に集約
// （旧ローカル定義は4値のみで application/closed_lost/lost/approved が欠落していた）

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

export async function POST(req: NextRequest) {
  const body = await req.json() as { conversation_id?: string; memo?: string };
  const convId = body.conversation_id;
  const memo = body.memo || "";
  if (!convId) return NextResponse.json({ ok: false }, { status: 400 });

  try {
    const db = getDb();

    const { data: conv } = await db
      .from("conversations")
      .select("status, property_customer_id, ai_draft, last_sender")
      .eq("id", convId)
      .single();

    if (!conv) return NextResponse.json({ ok: false, skipped: true });
    if (conv.last_sender !== "customer") return NextResponse.json({ ok: true, skipped: true });
    if (conv.ai_draft) return NextResponse.json({ ok: true, skipped: true, draft: conv.ai_draft as string });
    // 2026-10-21（ec4d5990）2番手で申込中（並行で探す）と明示的に決まった会話だけは止めず、物件提案中として作る（読めなければ止める）
    let parallelState: string | null = null;
    if (DRAFT_SKIP_STATUSES.has(conv.status as string)) {
      let par = false;
      if (PARALLEL_STATUSES.has(conv.status as string) && parallelSecondEnabled()) {
        try { par = parallelSecondActive(await loadPostApplyFacts(db, convId)); } catch { par = false; }
      }
      if (!par) return NextResponse.json({ ok: true, skipped: true });
      parallelState = effectiveStatusForParallel(conv.status as string, true);
    }
    // 2026-09-23 竹内「申込中は…ここ文生成しなくて大丈夫」: status の遅れに強い判定（app/lib/post-apply.ts）。読めなければ status のまま続行
    try {
      // 2026-10-21 印だけ残って戻した会話は止めない（Claude で作る・post-apply.ts badgeOnlyMovedBack）
      if (postApplyDraftSkip(await loadPostApplyFacts(db, convId))) return NextResponse.json({ ok: true, skipped: true, reason: "post_apply" });
    } catch (e) {
      console.warn("[generate-draft-bg] post-apply の記録が読めない → status の判定のまま続行:", e instanceof Error ? e.message : String(e));
    }

    const [{ data: msgs }, { data: pc }] = await Promise.all([
      db.from("messages").select("sender, text, created_at").eq("conversation_id", convId)
        .order("created_at", { ascending: false }).limit(20),
      conv.property_customer_id
        ? db.from("property_customers")
          .select("customer_name, desired_area, floor_plan, rent_min, rent_max, ai_summary, preferences, ng_points")
          .eq("id", conv.property_customer_id).single()
        : Promise.resolve({ data: null }),
    ]);

    const recentMsgs = ((msgs || []) as Array<{ sender: string; text: string; created_at?: string }>)
      .reverse()
      .map((m) => ({ sender: m.sender, text: m.text, createdAt: m.created_at }));

    // first_reply変換：スタッフ返信ゼロ + hearing → 初回挨拶文
    const hasStaffMsg = recentMsgs.some((m) => m.sender === "staff");
    const normalizedStatus = STATUS_ALIAS[conv.status as string] ?? conv.status;
    const effectiveState = !hasStaffMsg && normalizedStatus === "hearing" ? "first_reply" : (parallelState ?? (conv.status as string));

    const lastStaffIdx = recentMsgs.map((m, i) => m.sender === "staff" ? i : -1).filter((i) => i >= 0).at(-1);
    const msgsAfterStaff = lastStaffIdx !== undefined ? recentMsgs.slice(lastStaffIdx + 1) : recentMsgs;
    const unreplied = msgsAfterStaff
      .filter((m) => m.sender === "customer" && m.text && m.text !== "[画像]" && m.text !== "[動画]")
      .slice(-3);
    // 2026-09-09 Fable5: 複数通は MSG_SEP で結合（1通内の改行を「N通」に分割しない）＋配列でも渡す
    const customerMessages = unreplied.map((m) => m.text as string);
    const targetMessage = customerMessages.join(MSG_SEP);

    if (!targetMessage.trim()) return NextResponse.json({ ok: true, skipped: true });

    type PC = { customer_name?: string; desired_area?: string; floor_plan?: string; rent_min?: number; rent_max?: number; ai_summary?: string; preferences?: string; ng_points?: string } | null;
    const pcData = pc as PC;
    const dbConditions = [
      pcData?.desired_area && `エリア: ${pcData.desired_area}`,
      pcData?.floor_plan && `間取り: ${pcData.floor_plan}`,
      (pcData?.rent_min || pcData?.rent_max) && `家賃: ${pcData?.rent_min ? manYen(pcData.rent_min) + "万〜" : ""}${pcData?.rent_max ? manYen(pcData.rent_max) + "万" : ""}`,
      pcData?.preferences && `こだわり: ${pcData.preferences}`,
      pcData?.ng_points && `NG: ${pcData.ng_points}`,
    ].filter(Boolean).join(", ");
    const customerConditions = dbConditions || memo;

    // お客様メッセージから条件リストを自動抽出（短い行が3行以上 = 箇条書き条件リスト）
    const extractedLines = targetMessage.split("\n").map((l) => l.trim()).filter((l) => l.length > 0 && l.length <= 25);
    const extractedConditions = extractedLines.length >= 3 ? extractedLines.slice(0, 8).join("・") : "";
    const replyHint = extractedConditions
      ? `【お客様が列挙した条件・要望（返信で具体的に言及すること）】${extractedConditions}`
      : "";

    const baseUrl = process.env.NEXT_PUBLIC_SITE_URL
      ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3000");

    const draftRes = await fetch(`${baseUrl}/api/generate-reply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: targetMessage,
        customerMessages,
        state: effectiveState,
        customerName: pcData?.customer_name || "",
        recentMessages: recentMsgs,
        customerConditions,
        customerSummary: pcData?.ai_summary || "",
        replyHint,
        replyHintAuto: !!replyHint, // 2026-10-15 #7: 自動の手がかり（本質がブレインの番は材料に）
        // RLHF断絶修正: conversationId を渡して generate-reply 側の logKnowledgeApply を発火させる
        // （knowledge_apply_log 記録 → text_retention / deal_outcome フィードバック対象化）
        // ※ generate-reply 側も ai_draft を保存するが同一内容の冪等上書きのため二重化の実害なし
        conversationId: convId,
        // reply_modeゲート有効化（brain判定がaixなら自動ドラフトを生成しない）
        enforceReplyModeGate: true,
      }),
      signal: AbortSignal.timeout(90_000), // generate-reply Step1だけで最大45秒かかるため90秒必要
    });

    if (!draftRes.ok || !draftRes.body) {
      return NextResponse.json({ ok: false, error: "generation failed" });
    }

    const reader = draftRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "", metaDone = false, fullText = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      if (!metaDone) {
        buffer += chunk;
        const nl = buffer.indexOf("\n");
        if (nl >= 0) {
          try { const meta = JSON.parse(buffer.slice(0, nl)) as { ok: boolean }; if (!meta.ok) return NextResponse.json({ ok: false }); } catch { return NextResponse.json({ ok: false }); }
          metaDone = true;
          fullText = buffer.slice(nl + 1);
        }
      } else {
        fullText += chunk;
      }
    }

    // 内部タグ（<<<SUGGESTED_AIX:{...}>>> / <<<STOP_REASON:xxx>>>）を本文から除去してから保存
    // （generate-reply はストリーム末尾にトレーラーを付加するため、未除去のまま保存すると内部指示が顧客に届く事故になる。
    //   suggested_aix_meta は brain（runBrainAndNotify）が draft 生成前に書き込み済みのため、ここでは書かない）
    // 2026-12-10 作業員D: FINAL_CHECK 等も含めて内部の印を全部外す（draft-text.stripStreamTrailers）
    const finalDraft = stripStreamTrailers(fullText
      .replace(/\n?<<<SUGGESTED_AIX:[\s\S]*?>>>/g, "")
      .replace(/\n?<<<STOP_REASON:[\w-]*>>>/g, ""));
    if (!finalDraft) return NextResponse.json({ ok: false });

    // DBに保存（Realtimeで他デバイスにも反映）
    // bg-async が先に保存した有効ドラフトを上書きしない
    await db.from("conversations").update({ ai_draft: finalDraft }).eq("id", convId).is("ai_draft", null);

    return NextResponse.json({ ok: true, draft: finalDraft });
  } catch (e) {
    console.error("generate-draft-bg error:", e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
