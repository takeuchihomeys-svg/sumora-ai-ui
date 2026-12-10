// app/api/staff-call-note/route.ts — 電話の後にスタッフが入れる「電話の内容」（内部認証・LLM なし・DDL なし）
//   2026-12-10 竹内さんの決定（KB P1「電話の後はスタッフが内容を入れる」）・統括役の頼み（作業員L2代目）
//   GET  ?conversation_id=… → { ok, notes: StaffCallNote[]（新しい順・5件）, tag: 開いている確認の札の初めの値 | null }
//     12/10 昼（竹内さんの決定「電話の内容を入れるは電話完了した後に画面に表示」）: 画面の入口は AIX【電話する→電話終了後】だけ。tag は conversations.last_brain_meta.check_tag から
//   POST は 12/10 昼の統括役の決め（保存先を kind=call の1つにそろえる）で止めた＝410。callnote: の行の読み（GET・札・材料）は残す（本番は0行）。
//     電話終了後の記録は /api/customer-memo の kind=call の1行
//   POST { conversation_id, object?, property?, result } → お客様のメモ（customer_memos.items）の callnote: の1行。
//     入れた人は端末の印（x-staff-device）から staff_devices.writer を引く（無ければ null）
//   材料（ブレイン・返信の下書き・AIX【物件確認した】）に載せるのは STAFF_CHECK_NOTE_MATERIAL（既定 off）。決まりは app/lib/staff-call-note.ts
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { loadStaffCallNotes } from "@/app/lib/customer-memo-server";
import { supabase } from "@/app/lib/supabase-server";
import { callTagPrefillOf } from "@/app/lib/staff-call-note";

export const maxDuration = 20;
const ID_RE = /^[0-9a-f-]{36}$/i;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!ID_RE.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id required" }, { status: 400 });
  const [notes, tag] = await Promise.all([
    loadStaffCallNotes(conversationId),
    (async () => {
      try {
        const { data } = await supabase.from("conversations").select("last_brain_meta").eq("id", conversationId).maybeSingle();
        return callTagPrefillOf(((data as { last_brain_meta?: { check_tag?: unknown } | null } | null)?.last_brain_meta ?? null)?.check_tag);
      } catch { return null; }
    })(),
  ]);
  return NextResponse.json({ ok: true, notes: notes.slice(0, 5), tag }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  return NextResponse.json({ ok: false, error: "止めた: 電話の内容は AIX【電話する→電話終了後】で入れる（/api/customer-memo の kind=call）" }, { status: 410 });
}
