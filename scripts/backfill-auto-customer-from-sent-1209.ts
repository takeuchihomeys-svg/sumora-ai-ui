// scripts/backfill-auto-customer-from-sent-1209.ts — 一回きり (B)（作業員D・2026-12-09・竹内さんの決め「自動で作って良い」）
//   送った物件があるのにお客様の行が無い会話（書式の無い会話）に、ensureCustomerForSent と同じ決まりで、
//   同じ LINE の行に結ぶか最小の行を作って結ぶ。アカウントまたぎ（(C)）は触らない。
//   既定は書かない（--dry-run と同じ・前後を出すだけ）。--apply --out=<json> の時だけ書く。消さない。重い読みなので 22時〜翌8時。
// 使い方: npx tsx --env-file=.env.local scripts/backfill-auto-customer-from-sent-1209.ts [--days=30] [--apply --out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { ensureCustomerForSent } from "../app/lib/auto-customer-from-sent";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const apply = process.argv.includes("--apply");
const days = Number(arg("days") ?? 30);

(async () => {
  if (apply && !arg("out")) throw new Error("--apply には --out=<前後の JSON> が要る");
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const rows: Array<{ id: string; conversation_id: string }> = [];
  for (let a = 0; ; a += 1000) {
    const { data, error } = await db.from("sent_properties").select("id, conversation_id")
      .is("property_customer_id", null).not("conversation_id", "is", null).gte("sent_at", since).order("id").range(a, a + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as typeof rows));
    if (!data || data.length < 1000) break;
  }
  const convIds = [...new Set(rows.map((r) => r.conversation_id))];
  const items: Array<{ conversation: string; sentRows: number; before: { property_customer_id: null }; after: unknown }> = [];
  let created = 0, linked = 0, skipped = 0;
  for (const c of convIds) {
    const { data: conv } = await db.from("conversations").select("property_customer_id").eq("id", c).maybeSingle();
    if ((conv as { property_customer_id?: string | null } | null)?.property_customer_id) continue; // (A) の対象
    const n = rows.filter((r) => r.conversation_id === c).length;
    const r = await ensureCustomerForSent(db, c, { force: true, dryRun: !apply });
    items.push({ conversation: c, sentRows: n, before: { property_customer_id: null }, after: r });
    if (r.action === "created") created++; else if (r.action === "linked_existing") linked++; else skipped++;
    const what = r.action === "created" ? `作る（欄: ${Object.entries(r.fields ?? {}).map(([k, v]) => `${k}=${String(v).slice(0, 30)}`).join("・") || "なし"}）`
      : r.action === "linked_existing" ? `同じ LINE の行 ${r.customerId?.slice(0, 8)} に結ぶ` : `触らない（${r.reason}）`;
    console.log(`  会話 ${c.slice(0, 8)}・送った ${n}行: ${what}${apply && r.filled != null ? `・送った行を結んだ ${r.filled}` : ""}`);
  }
  console.log(`お客様の行が無い会話: ${items.length}（作る ${created}・結ぶ ${linked}・触らない ${skipped}）・送った行 ${items.reduce((s, x) => s + x.sentRows, 0)}`);
  if (arg("out")) { writeFileSync(arg("out")!, JSON.stringify({ at: new Date().toISOString(), apply, days, items }, null, 1)); console.log(`前後: ${arg("out")}`); }
  if (!apply) console.log("（書いていない・--apply --out=<json> で書く）");
})().catch((e) => { console.error(e); process.exit(1); });
