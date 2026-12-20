// app/api/aix/pref-equipment/route.ts — AIX【物件について】→「設備について」で、お客様の問いから設備が拾えない時の先入れ（読むだけ）
// 2026-12-09 作業員L2（pref_map ⑦'・PREF_MAP_AIX_ABOUT・既定 off）: こだわりの地図の設備の項目が必須か強く言った物なら、その設備の名前を返す。
//   off・地図が無い・項目が無い時は空（画面は今まで通り空のまま）。地図は readPrefMap だけで読む（pref-map-use-server.loadPrefMap）
import { NextRequest, NextResponse } from "next/server";
import { requireInternalAuth } from "@/app/lib/api-auth";

export async function GET(req: NextRequest) {
  const authError = requireInternalAuth(req);
  if (authError) return authError;
  const conversationId = (req.nextUrl.searchParams.get("conversation_id") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(conversationId)) return NextResponse.json({ ok: false, error: "conversation_id が無い" }, { status: 400 });
  const pmu = await import("@/app/lib/pref-map-use-server");
  // 段（yuma・pct）はこの会話で読む
  const ss = await import("@/app/lib/switch-stage");
  const on = ss.runWithSwitchStage(await ss.loadSwitchStageCtx(conversationId), () => pmu.prefMapAixAboutOn());
  if (!on) return NextResponse.json({ ok: true, equipment: "" });
  const { supabase } = await import("@/app/lib/supabase-server");
  const { data: conv } = await supabase.from("conversations").select("property_customer_id").eq("id", conversationId).maybeSingle();
  const pcId = (conv as { property_customer_id?: string | null } | null)?.property_customer_id ?? null;
  const map = await pmu.loadPrefMap(supabase, pcId);
  const [{ prefMapAboutEquipment }, { equipmentFromQuestion }] = await Promise.all([import("@/app/lib/pref-map-use"), import("@/app/lib/aix-sent-equipment")]);
  const equipment = prefMapAboutEquipment("", map, equipmentFromQuestion);
  return NextResponse.json({ ok: true, equipment });
}
