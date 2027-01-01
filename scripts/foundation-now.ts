// scripts/foundation-now.ts — 今強化している土台の一覧を出す（台帳 #2248 ②・読むだけ・LLM 0）
//
// 報告の前・作業を始める前に回す。決まりは scripts/lib/foundation-now.ts（朝の1枚 self-improve.ts も同じ関数で出す）。
// 実行: npx tsx --env-file=.env.local scripts/foundation-now.ts [--days=7] [--max=40] [--json]
import { createClient } from "@supabase/supabase-js";
import { foundationNowFromDb } from "./lib/foundation-now-server";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const r = await foundationNowFromDb(sb, { days: Number(arg("days", "7")) || 7, max: Number(arg("max", "40")) || 40 });
  if (argv.includes("--json")) { console.log(JSON.stringify(r.rows, null, 1)); return; }
  for (const l of r.lines) console.log(l);
}
main().catch((e) => { console.error(String(e instanceof Error ? e.message : e)); process.exit(1); });
