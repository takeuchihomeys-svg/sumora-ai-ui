// app/api/aix/property-about-facts/route.ts — AIX【物件確認した】→物件について の入力の既定値（読むだけ・LLM なし）
//   2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件の資料から埋められる既定値は埋める（例 入居可能時期 2026/12下旬・現況 居住中）。
//   この会話で読んだ物件の資料の書き写し（image_read_ledgers.ledger.transcript）から propertyAboutFacts で読む。
//   物件名が分かる時はその名前が書いてある資料を先に・無ければ一番新しい物件の資料。読めない欄は null（画面は空のまま）
//   GET ?conversation_id=…&name=…&room=… → { ok, facts: PropertyAboutFacts | null, source: { at, matchedName } | null }
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";
import { supabase } from "@/app/lib/supabase-server";
import { propertyAboutFacts } from "@/app/lib/aix-check-about";

export const maxDuration = 15;
const norm = (s: string) => s.normalize("NFKC").replace(/[\s・･]/g, "").toLowerCase();

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const sp = req.nextUrl.searchParams;
  const conversationId = (sp.get("conversation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id が無い" }, { status: 400 });
  const name = (sp.get("name") ?? "").trim();
  const room = (sp.get("room") ?? "").trim();
  const { data, error } = await supabase.from("image_read_ledgers").select("ledger, created_at").eq("conversation_id", conversationId)
    .not("ledger", "is", null).order("created_at", { ascending: false }).limit(30);
  if (error) return NextResponse.json({ ok: true, facts: null, source: null });
  const rows = ((data ?? []) as Array<{ ledger: { transcript?: string; isProperty?: boolean } | null; created_at: string }>)
    .filter((r) => r.ledger?.isProperty && (r.ledger.transcript ?? "").trim());
  if (!rows.length) return NextResponse.json({ ok: true, facts: null, source: null });
  const key = name ? norm(name.replace(/\s*\d{1,4}\s*号室?$/, "")) : "";
  const hit = key.length >= 2 ? rows.find((r) => norm(r.ledger!.transcript!).includes(key)) : undefined;
  // 物件名を渡されて資料に無い時は、別の物件の値を入れない（空のまま）
  if (key.length >= 2 && !hit) return NextResponse.json({ ok: true, facts: null, source: null });
  const row = hit ?? rows[0];
  const facts = propertyAboutFacts(row.ledger!.transcript!, room || null);
  return NextResponse.json({ ok: true, facts, source: { at: row.created_at, matchedName: !!hit } }, { headers: { "Cache-Control": "no-store" } });
}
