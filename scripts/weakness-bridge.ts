// scripts/weakness-bridge.ts — 弱い所の表（brain_weaknesses）を分野ごとの束で台帳の柱の列へ（手で回す時・台帳 #1837 ③・KB e237c114）
//   毎朝は scripts/self-improve.ts --write が同じ関数（scripts/lib/weakness-bridge-run.ts）を呼ぶ。表は読むだけ（fixed にしない）。LLM なし。
// 使い方: npx tsx --env-file=.env.local scripts/weakness-bridge.ts [--dry]
import { createClient } from "@supabase/supabase-js";
import { syncWeaknessBundles, weakBridgeLine } from "./lib/weakness-bridge-run";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）"); process.exit(1); }
const sb = createClient(url, key, { auth: { persistSession: false } });
syncWeaknessBundles(sb, { dry: process.argv.includes("--dry") })
  .then((r) => console.log(weakBridgeLine(r)))
  .catch((e) => { console.error(e instanceof Error ? e.message : String(e)); process.exit(1); });
