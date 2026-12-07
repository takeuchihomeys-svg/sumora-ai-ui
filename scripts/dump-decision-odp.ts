// scripts/dump-decision-odp.ts — 約束の一生の ④統括の元: ブレインの判断の記録（brain_decision_logs）の時刻と digest.odp を書き出す（台帳 #664・作業員L・2026-11-30・読むだけ・LLM なし）
//   会話は頭8字だけ・本文は読まない。晩の費用0の仕事が audit-promise-lifecycle --odp=<この json> の前に流す（DB の全件読み＝夜だけ）。
//   実行: npx tsx --env-file=.env.local scripts/dump-decision-odp.ts [--days=35] --out=<json>
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { isTestConversation } from "../app/lib/test-conversations";
import { overdueDigestOf } from "../app/lib/conductor-overdue-promises";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const days = Number(arg("days", "35")) || 35, out = arg("out", "");
  if (!out) throw new Error("--out=<json> が要る");
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const rows: Array<{ conv: string; at: string; odp: string | null }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("brain_decision_logs").select("id, conversation_id, created_at, digest").gte("created_at", since).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Array<{ conversation_id: string | null; created_at: string; digest: Record<string, unknown> | null }>;
    for (const r of page) {
      if (!r.conversation_id || isTestConversation(r.conversation_id)) continue;
      // 2026-12-04 作業員L 2代目（#952）: 11/25 より前の番は鍵が op（期日超えの形の時だけ拾う＝conductor-overdue-promises.overdueDigestOf）
      const odp = overdueDigestOf(r.digest);
      rows.push({ conv: r.conversation_id.slice(0, 8), at: r.created_at, odp });
    }
    if (page.length < 1000) break;
  }
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), days, rows }, null, 0));
  console.log(`判断の記録 ${rows.length}行（odp あり ${rows.filter((r) => r.odp).length}）→ ${out}`);
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
