// npx tsx --env-file=<サービスの鍵の .env.local> scripts/customer-from-freetext-one.ts --conv=<会話の id> [--apply]
// 2026-12-10 作業員L2: お客様の番を待たずに、1つの会話だけ AUTO_CUSTOMER_FROM_FREETEXT と同じ作り方で行を作る（既定は dry-run・--apply で書く）。
//   スイッチの段は見ない（force）。作る条件・二重に作らない守りは customer-from-freetext.ensureCustomerFromFreetext のまま
import { createClient } from "@supabase/supabase-js";
import { ensureCustomerFromFreetext } from "../app/lib/customer-from-freetext";

const conv = process.argv.find((a) => a.startsWith("--conv="))?.split("=")[1];
const apply = process.argv.includes("--apply");
if (!conv) { console.error("--conv=<会話の id> が要ります"); process.exit(1); }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const r = await ensureCustomerFromFreetext(db, conv, { force: true, dryRun: !apply });
  console.log(JSON.stringify({ apply, action: r.action, reason: r.reason ?? null, customerId: r.customerId ? r.customerId.slice(0, 8) : null, fields: r.fields ?? null }));
})();
