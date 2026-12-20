// scripts/brain-reach.ts — on にした直しの「ブレインへの届き」3段と、印が無い材料の直しの台帳の行（2026-12-07 作業員D・決まりは scripts/lib/brain-reach.ts）
// 実行: npx tsx --env-file=<鍵のある .env.local> scripts/brain-reach.ts [--write]
//   既定は数えるだけ。--write は JST 22時〜翌9時だけ台帳に書く（二重防止）。毎朝の self-improve --write も同じ関数を回す
import { createClient } from "@supabase/supabase-js";
import { brainReach } from "./lib/brain-reach";
import { MARK_EXEMPT } from "./audit-switch-marks";

(async () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（鍵のある .env.local を --env-file に）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const r = await brainReach(sb, { write: process.argv.includes("--write"), exempt: MARK_EXEMPT });
  console.log(r.lines.join("\n"));
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
