// scripts/improve-share.ts — 毎朝の【改善の共有】の文を手元で見る（既定は送らない・LLM なし）
//   2026-12-23 竹内さん「売上番長のところで共有っていうのを毎日1回」（app/lib/daily-improve-share.ts・朝の報告 morning-report の2通目）
// 実行: npx tsx --env-file=.env.local scripts/improve-share.ts            … 今の24時間の文を出すだけ（送らない）
import { createClient } from "@supabase/supabase-js";
import { loadImproveShareFacts, buildImproveShareText } from "../app/lib/daily-improve-share";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL・SUPABASE_SERVICE_ROLE_KEY が無い（--env-file=.env.local）"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
loadImproveShareFacts(sb).then((f) => {
  if (process.argv.includes("--json")) console.log(JSON.stringify(f, null, 2));
  console.log(buildImproveShareText(f));
}).catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
