// scripts/backfill-sent-properties-link-1209.ts — 一回きり (A)（作業員D・2026-12-09・統括役の頼み）
//   会話が物件顧客に結ばれているのに、その会話の sent_properties の property_customer_id が空の行を、会話の顧客で埋める。
//   対象は「会話 conversations.property_customer_id が入っている」行だけ（(B) 顧客の行が無い会話・(C) アカウントまたぎは触らない）。
//   既定は書かない（--dry-run と同じ）。--apply の時だけ書く: 前後を JSON に残す（--out 必須）・空きだけの条件付き・消さない。
//   重い読みなので 22時〜翌8時に回す。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-sent-properties-link-1209.ts [--days=30] [--apply --out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { fillSentPropertiesCustomer } from "../app/lib/sent-properties-link";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const days = Number(arg("days") ?? 30);

async function main() {
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows: Array<{ id: string; conversation_id: string | null; property_name: string | null; sent_at: string | null; source: string | null }> = [];
  for (let a = 0; ; a += 1000) {
    const { data, error } = await db.from("sent_properties").select("id, conversation_id, property_name, sent_at, source")
      .is("property_customer_id", null).not("conversation_id", "is", null).gte("sent_at", since).order("id").range(a, a + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 1000) break;
  }
  const convIds = [...new Set(rows.map((r) => r.conversation_id!))];
  const convPc = new Map<string, string | null>();
  for (let i = 0; i < convIds.length; i += 25) {
    const { data, error } = await db.from("conversations").select("id, property_customer_id").in("id", convIds.slice(i, i + 25));
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as Array<{ id: string; property_customer_id: string | null }>) convPc.set(c.id, c.property_customer_id);
  }
  const linked = convIds.filter((c) => convPc.get(c));
  const unlinked = convIds.filter((c) => !convPc.get(c));
  console.log(`顧客の空きの送った行（${days}日）: ${rows.length}行・${convIds.length}会話`);
  console.log(`  会話は顧客に結ばれている（埋める対象）: ${linked.length}会話・${rows.filter((r) => convPc.get(r.conversation_id!)).length}行`);
  console.log(`  会話も顧客が無い（(B)/(C)・触らない）: ${unlinked.length}会話・${rows.filter((r) => !convPc.get(r.conversation_id!)).length}行`);
  const out: Array<{ conversation: string; customer: string; before: Array<{ id: string; property_customer_id: null; property_name: string | null; sent_at: string | null; source: string | null }>; after_filled: string[]; error?: string }> = [];
  for (const c of linked) {
    const pc = convPc.get(c)!;
    const before = rows.filter((r) => r.conversation_id === c).map((r) => ({ id: r.id, property_customer_id: null, property_name: r.property_name, sent_at: r.sent_at, source: r.source }));
    console.log(`  会話 ${c.slice(0, 8)} → 顧客 ${pc.slice(0, 8)}: ${before.length}行（前 null → 後 ${pc.slice(0, 8)}）`);
    if (!apply) { out.push({ conversation: c, customer: pc, before, after_filled: [] }); continue; }
    const r = await fillSentPropertiesCustomer(db, c, pc, { force: true });
    out.push({ conversation: c, customer: pc, before, after_filled: r.ids, ...(r.error ? { error: r.error } : {}) });
    console.log(`    埋めた ${r.filled}行${r.error ? `・失敗 ${r.error}` : ""}`);
  }
  if (arg("out")) { writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), apply, days, items: out }, null, 2)); console.log(`前後: ${arg("out")}`); }
  if (!apply) console.log("（書いていない・--apply --out=<json> で書く）");
}
main().catch((e) => { console.error(e); process.exit(1); });
