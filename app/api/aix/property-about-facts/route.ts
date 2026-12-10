// app/api/aix/property-about-facts/route.ts — AIX【物件確認した】→物件について の入力の既定値（読むだけ・LLM なし）
//   2026-12-10 竹内さんの指示（AI 提案 1cff5e4f）: 物件の資料から埋められる既定値は埋める（例 入居可能時期 2026/12下旬・現況 居住中）。
//   この会話で読んだ物件の資料の書き写し（image_read_ledgers.ledger.transcript）から propertyAboutFacts で読む。
//   物件名が分かる時はその名前が書いてある資料を先に・無ければ一番新しい物件の資料。読めない欄は null（画面は空のまま）
//   GET ?conversation_id=…&name=…&room=… → { ok, facts: PropertyAboutFacts | null, source: { at, matchedName } | null }
//   2026-12-10 作業員D: &with_prev=1 の時だけ prev_sends（この会話の AIX【物件確認した】の送信 直近20・送った物件名と選んだ値）も返す
//     （入居可能日の確認の欄の先入れ・app/lib/aix-field-prefill.ts・NEXT_PUBLIC_AIX_FIELD_PREFILL。1会話の軽い読み）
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
  const prev = sp.get("with_prev") === "1" ? await prevSendsOf(conversationId) : undefined;
  const withPrev = <T extends Record<string, unknown>>(b: T) => (prev ? { ...b, prev_sends: prev } : b);
  const { data, error } = await supabase.from("image_read_ledgers").select("ledger, created_at").eq("conversation_id", conversationId)
    .not("ledger", "is", null).order("created_at", { ascending: false }).limit(30);
  if (error) return NextResponse.json(withPrev({ ok: true, facts: null, source: null }));
  const rows = ((data ?? []) as Array<{ ledger: { transcript?: string; isProperty?: boolean } | null; created_at: string }>)
    .filter((r) => r.ledger?.isProperty && (r.ledger.transcript ?? "").trim());
  if (!rows.length) return NextResponse.json(withPrev({ ok: true, facts: null, source: null }));
  const key = name ? norm(name.replace(/\s*\d{1,4}\s*号室?$/, "")) : "";
  const hit = key.length >= 2 ? rows.find((r) => norm(r.ledger!.transcript!).includes(key)) : undefined;
  // 物件名を渡されて資料に無い時は、別の物件の値を入れない（空のまま）
  if (key.length >= 2 && !hit) return NextResponse.json(withPrev({ ok: true, facts: null, source: null }));
  const row = hit ?? rows[0];
  const facts = propertyAboutFacts(row.ledger!.transcript!, room || null);
  return NextResponse.json(withPrev({ ok: true, facts, source: { at: row.created_at, matchedName: !!hit } }), { headers: { "Cache-Control": "no-store" } });
}

async function prevSendsOf(conversationId: string): Promise<Array<{ at: string; aixType: string; propertyNames: string[]; choices: Record<string, unknown> | null }>> {
  const { data, error } = await supabase.from("aix_usage_logs").select("created_at, aix_type, property_names, picker_choices")
    .eq("conversation_id", conversationId).eq("aix_type", "property_check_result").order("created_at", { ascending: false }).limit(20);
  if (error) return [];
  return ((data ?? []) as Array<{ created_at: string; aix_type: string; property_names: string[] | null; picker_choices: Record<string, unknown> | null }>)
    .map((r) => ({ at: r.created_at, aixType: r.aix_type, propertyNames: propNamesOf(r), choices: r.picker_choices ?? null }));
}

/** 送った物件名（無ければ入居可能日の確認で記録した物件 move_in_prop_name） */
function propNamesOf(r: { property_names: string[] | null; picker_choices: Record<string, unknown> | null }): string[] {
  const names = (r.property_names ?? []).filter((x) => typeof x === "string" && x.trim());
  if (names.length) return names;
  const m = r.picker_choices?.move_in_prop_name;
  return typeof m === "string" && m.trim() ? [m.trim()] : [];
}
