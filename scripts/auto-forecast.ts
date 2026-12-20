// scripts/auto-forecast.ts — 見込みの無い on の直しに見込みを自動で付ける（過去の分の付け直し・2026-12-07 作業員D・決まりは scripts/lib/auto-forecast.ts）
// 実行: npx tsx --env-file=<鍵のある .env.local> scripts/auto-forecast.ts [--write]
//   既定は数えるだけ。--write は JST 22時〜翌9時だけ書く（統括役: 書き込みは22時以降）。毎朝の self-improve --write も同じ関数を回す
import { createClient } from "@supabase/supabase-js";
import { applyAutoForecasts } from "./lib/auto-forecast";
import { MARK_EXEMPT } from "./audit-switch-marks";
import { writerMarkTable } from "./lib/exam-snapshot-need";

(async () => {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY が無い（鍵のある .env.local を --env-file に）");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key, { auth: { persistSession: false } });
  const r = await applyAutoForecasts(sb, { write: process.argv.includes("--write"), exempt: MARK_EXEMPT, writer: writerMarkTable() });
  console.log(r.lines.join("\n"));
})().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
