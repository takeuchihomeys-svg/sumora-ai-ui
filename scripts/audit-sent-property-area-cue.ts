// scripts/audit-sent-property-area-cue.ts — 案 C の当て直し（読むだけ・LLM なし・軽い読み）: 直近に物件の画像・URL を送ってきたお客様の会話を数件選び、
//   送ってきた物件の駅と希望エリアを並べ、候補の1行を目で読む。名前は出さない（会話は頭8字）
// 実行: npx tsx --env-file=.env.local scripts/audit-sent-property-area-cue.ts [--days=30] [--max=25]
import { createClient } from "@supabase/supabase-js";
import { loadCustomerSentPropertyBlock } from "../app/lib/customer-sent-property-server";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { sentAreaCandidates, sentAreaStaffLine } from "../app/lib/sent-property-area-cue";
const arg = (k: string, d: number) => Number(process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d);
(async () => {
  process.env.CUSTOMER_SENT_PORTAL_FETCH = "off"; // 外のページは読まない
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const idx = await loadStationTokenIndex(sb as never);
  if (!idx) throw new Error("駅の表が読めない");
  const since = new Date(Date.now() - arg("days", 30) * 864e5).toISOString();
  const { data } = await sb.from("messages").select("conversation_id, created_at").eq("sender", "customer").gte("created_at", since)
    .or("text.ilike.%【物件の資料】%,text.ilike.%suumo.jp%,text.ilike.%homes.co.jp%,text.ilike.%athome.co.jp%").order("created_at", { ascending: false }).limit(400);
  const convs = [...new Set(((data ?? []) as Array<{ conversation_id: string }>).map((r) => r.conversation_id))].slice(0, arg("max", 25));
  let withItems = 0, withCand = 0;
  for (const cid of convs) {
    const r = await loadCustomerSentPropertyBlock(sb as never, cid);
    if (!r.items.length) { console.log(`- ${cid.slice(0, 8)} 物件の値なし（${r.reason}）`); continue; }
    withItems++;
    const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", cid).maybeSingle();
    let area: string | null = null;
    if (cv?.property_customer_id) { const { data: pc } = await sb.from("property_customers").select("desired_area").eq("id", cv.property_customer_id).maybeSingle(); area = (pc?.desired_area as string | null) ?? null; }
    const cs = sentAreaCandidates(r.items, area, idx);
    if (cs.length) withCand++;
    console.log(`■ ${cid.slice(0, 8)} 希望エリア「${String(area ?? "").slice(0, 50)}」 送ってきた物件の駅: ${r.items.map((i) => i.station ?? "?").join("・")}`);
    console.log(`   → ${sentAreaStaffLine(cs) || "（候補なし）"}${cs[0]?.words.length ? `／一言「${cs[0].words[0]}」` : ""}`);
  }
  console.log(`\n会話 ${convs.length}・物件の値あり ${withItems}・候補あり ${withCand}`);
})().catch((e) => { console.error(e); process.exit(1); });
