// app/api/picker-suggest-material/route.ts — AIX のピッカーの【おすすめ】の材料（内部認証・LLM なし・読むだけ）
//   2026-12-10 竹内さん（54f412ce「入居日について聞かれているのに初期費用について」）・統括役の決め（作業員L2代目）
//   GET ?conversation_id=… → { ok, material: { checkObject（開いている確認の約束の中身）, brainTexts（ブレインの今の番の読み）, decisionSource } }
//   決め方は app/lib/picker-suggest.ts（画面がこの材料とお客様の今の番の言葉で決める）
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { supabase } from "@/app/lib/supabase-server";
import { pickerMaterialFromMeta } from "@/app/lib/picker-suggest";

export const maxDuration = 15;
const ID_RE = /^[0-9a-f-]{36}$/i;

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!ID_RE.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id required" }, { status: 400 });
  try {
    const { data } = await supabase.from("conversations").select("last_brain_meta").eq("id", conversationId).maybeSingle();
    const material = pickerMaterialFromMeta((data as { last_brain_meta?: unknown } | null)?.last_brain_meta ?? null);
    return NextResponse.json({ ok: true, material }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "read failed" }, { status: 500 });
  }
}
