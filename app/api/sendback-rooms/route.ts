// app/api/sendback-rooms/route.ts — GET ?conversation_id=… こちらが送った物件のうちお客様が資料を送り返してきた部屋（内部認証・読むだけ・LLM なし）
//   2026-12-10 作業員L2（竹内さん 19:40・aix_feature_suggestions 96dcbb67）。当て方は app/lib/sendback-rooms.ts（純関数）。
//   読む物（どれも会話で絞った軽い読み・60日）: 売上サポの行（送った物＋同じ部屋の行の id）・送った物件（お客様に届いた行）・お客様の【物件の資料】の発言
//   → { ok, rooms: SendbackRoom[], latestItems }。画面のスイッチ（AIX_CHOICE_SENDBACK_MARK・既定 off）は画面が見る
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { supabase } from "@/app/lib/supabase-server";
import { sendbackRoomsOf, latestSendbackItemCount, type SendbackSent } from "@/app/lib/sendback-rooms";

export const maxDuration = 15;
const DAYS = 60;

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
    const [pk, sp, ms] = await Promise.all([
      supabase.from("property_pickups").select("id, property_name, room_no, sent_at, status")
        .or(byConvOrPc).gte("created_at", since).is("expired_at", null).order("created_at", { ascending: false }).limit(200),
      supabase.from("sent_properties").select("property_name, room_no, delivery, source")
        .or(byConvOrPc).gte("sent_at", since).limit(200),
      supabase.from("messages").select("text, created_at")
        .eq("conversation_id", conversationId).eq("sender", "customer").gte("created_at", since).like("text", "%【物件の資料】%")
        .order("created_at", { ascending: false }).limit(60),
    ]);
    type Pk = { id: number; property_name: string | null; room_no: string | null; sent_at: string | null; status: string | null };
    const pickups = (pk.data ?? []) as Pk[];
    // 送った物だけを当てる相手にする（売上サポの送った行・お客様に届いた送付）。同じ部屋のまだ送っていない行は id だけ寄せる
    const sentPk: SendbackSent[] = pickups.filter((p) => p.sent_at || p.status === "sent").map((p) => ({ name: p.property_name, room: p.room_no, pickupId: p.id }));
    const sentSp: SendbackSent[] = ((sp.data ?? []) as Array<{ property_name: string | null; room_no: string | null; delivery: string | null; source: string | null }>)
      .filter((s) => s.delivery === "customer" || (s.delivery == null && s.source !== "line_group"))
      .map((s) => ({ name: s.property_name, room: s.room_no }));
    const msgs = ((ms.data ?? []) as Array<{ text: string | null; created_at: string }>).map((m) => ({ text: m.text, at: m.created_at }));
    // 同じ部屋のまだ送っていない売上サポの行も id に寄せる（見積書作成はどの行からでも同じ部屋）
    const rooms = sendbackRoomsOf([...sentPk, ...sentSp], msgs, pickups.map((p) => ({ name: p.property_name, room: p.room_no, pickupId: p.id })));
    console.log(JSON.stringify({ tag: "sendback-rooms", conv: conversationId.slice(0, 8), n: rooms.length, msgs: msgs.length }));
    return NextResponse.json({ ok: true, rooms, latestItems: latestSendbackItemCount(msgs) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.warn("[sendback-rooms] failed:", conversationId.slice(0, 8), e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, rooms: [], latestItems: 0 }, { status: 500 });
  }
}
