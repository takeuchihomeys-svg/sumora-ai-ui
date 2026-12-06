// app/api/aix-property-choices/route.ts
// GET /api/aix-property-choices?conversation_id=… — AIX【物件確認した】【見積書送る】で選ぶ「この会話の AIX ツールの物件」（読むだけ・LLM を呼ばない・内部認証）
//   2026-12-06 作業員A（竹内さん 17時「物件確認した・見積書送る で、AIX ツールの物件から選択できるようにする」）。まとめ方と札は app/lib/aix-property-choices.ts（純関数）
//   画面のスイッチ NEXT_PUBLIC_AIX_PROPERTY_CHOICE（既定 off）。この API 自体は読むだけ
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { supabase } from "@/app/lib/supabase-server";
import { buildAixPropertyChoices, type ChoiceInput } from "@/app/lib/aix-property-choices";
import { loadEstimateHandoff } from "@/app/lib/estimate-handoff-server";

export const maxDuration = 20;
const DAYS = 60;
const CUSTOMER_SOURCES = new Set(["customer_quoted", "customer_named", "customer_brought"]);

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id required" }, { status: 400 });
  const since = new Date(Date.now() - DAYS * 86400_000).toISOString();
  try {
    const { data: cv } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
    const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
    const byConvOrPc = pcId ? `conversation_id.eq.${conversationId},property_customer_id.eq.${pcId}` : `conversation_id.eq.${conversationId}`;
    const [pk, sp, si, er, ho] = await Promise.all([
      supabase.from("property_pickups").select("id, property_name, room_no, created_at, sent_at, status, page_image_url, trim_image_url, pdf_blob_url, pdf_url")
        .or(byConvOrPc).gte("created_at", since).is("expired_at", null).order("created_at", { ascending: false }).limit(150),
      supabase.from("sent_properties").select("property_name, room_no, sent_at, channel, source, delivery, image_url")
        .or(byConvOrPc).gte("sent_at", since).order("sent_at", { ascending: false }).limit(200),
      supabase.from("sent_image_properties").select("property_name, room_no, channel, created_at, image_url")
        .eq("conversation_id", conversationId).gte("created_at", since).order("created_at", { ascending: false }).limit(200),
      supabase.from("estimate_records").select("property_name, room_no, created_at")
        .eq("conversation_id", conversationId).gte("created_at", since).order("created_at", { ascending: false }).limit(50),
      loadEstimateHandoff(conversationId, {}).catch(() => null),
    ]);
    const choice = ho?.choice;
    const pointed = [choice?.target, ...(choice?.candidates ?? []), ...(choice?.others ?? [])]
      .filter((t): t is NonNullable<typeof t> => !!t && CUSTOMER_SOURCES.has(String(t.source)))
      .map((t) => ({ name: t.name, room: t.room, at: t.at, imageUrls: (t.materials ?? []).map((m) => m.url).filter(Boolean) }));
    const input: ChoiceInput = {
      pickups: (pk.data ?? []) as ChoiceInput["pickups"],
      // お客様に届いた行だけ（★物件出し★への共有は除く・一覧の API と同じ線）
      sent: ((sp.data ?? []) as Array<ChoiceInput["sent"][number] & { delivery: string | null }>).filter((s) => s.delivery === "customer" || (s.delivery == null && s.source !== "line_group")),
      sentImages: (si.data ?? []) as ChoiceInput["sentImages"],
      estimates: (er.data ?? []) as ChoiceInput["estimates"],
      customer: pointed,
    };
    const choices = buildAixPropertyChoices(input);
    console.log(JSON.stringify({ tag: "aix-property-choices", conv: conversationId.slice(0, 8), n: choices.length, pickups: input.pickups.length, sent: input.sent.length, sentImages: input.sentImages.length, customer: pointed.length }));
    return NextResponse.json({ ok: true, choices }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.warn("[aix-property-choices] failed:", conversationId.slice(0, 8), e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: "failed" }, { status: 500 });
  }
}
