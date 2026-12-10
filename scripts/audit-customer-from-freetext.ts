// npx tsx --env-file=<サービスの鍵の .env.local> scripts/audit-customer-from-freetext.ts [--days=30]
// 2026-12-10 作業員L2: AUTO_CUSTOMER_FROM_FREETEXT の dry-run（読むだけ・書かない）。
//   行の無い会話（直近 N 日に動いた物）ごとに、お客様の通だけから作る欄（customer-from-freetext.freetextCustomerFields）と、
//   同じ LINE の行の有無（あれば作らずに結ぶ）を並べる。名前は出さない（会話の id8 だけ）
import { createClient } from "@supabase/supabase-js";
import { freetextCustomerFields, FREETEXT_LOOK_BACK_MSGS } from "../app/lib/customer-from-freetext";

const days = Number(process.argv.find((a) => a.startsWith("--days="))?.split("=")[1] ?? 30);
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data: convs, error } = await db.from("conversations").select("id, line_user_id, updated_at").is("property_customer_id", null).gte("updated_at", since).order("updated_at", { ascending: false }).limit(300);
  if (error) throw error;
  let create = 0, link = 0, none = 0;
  for (const c of (convs ?? []) as Array<{ id: string; line_user_id: string | null }>) {
    const { data: msgs } = await db.from("messages").select("text").eq("conversation_id", c.id).eq("sender", "customer").order("created_at", { ascending: false }).limit(FREETEXT_LOOK_BACK_MSGS);
    const texts = ((msgs ?? []) as Array<{ text: string | null }>).map((m) => m.text).reverse();
    const f = freetextCustomerFields(texts, { ZERO_INITIAL_COST_COND: "on" });
    const { count } = c.line_user_id ? await db.from("property_customers").select("id", { count: "exact", head: true }).eq("line_user_id", c.line_user_id) : { count: 0 };
    const action = !f ? "none" : (count ?? 0) > 0 ? "link_existing" : "create";
    if (action === "create") create++; else if (action === "link_existing") link++; else none++;
    console.log(`${c.id.slice(0, 8)}\t通${texts.length}\t${action}\t${f ? JSON.stringify(f) : "-"}`);
  }
  console.log(`\n${days}日・行の無い会話 ${(convs ?? []).length}: 作る ${create}・同じ LINE の行に結ぶ ${link}・作らない ${none}`);
})();
