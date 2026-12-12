// scripts/lib/stage-up-candidates-load.ts — 段上げの候補（app/lib/stage-up-candidates.ts）の材料を集める口（DB は rollout_overrides と ops_anomalies の rollout_down の軽い読みだけ・LLM なし）
//   単独で回す: npx tsx --env-file=.env.local scripts/lib/stage-up-candidates-load.ts
import type { SupabaseClient } from "@supabase/supabase-js";
import { stageUpCandidates, stageUpMorningLines, ROLLBACK_LOOKBACK_DAYS, type OverrideRow, type RollbackRecord, type StageUpResult } from "../../app/lib/stage-up-candidates";

export async function runStageUpCandidates(sb: SupabaseClient, nowMs: number = Date.now()): Promise<StageUpResult> {
  const since = new Date(nowMs - ROLLBACK_LOOKBACK_DAYS * 864e5).toISOString();
  const [{ data: ro, error: e1 }, { data: an, error: e2 }] = await Promise.all([
    sb.from("rollout_overrides").select("switch_name,stage,reason,set_by,updated_at").limit(3000),
    sb.from("ops_anomalies").select("first_seen_at,detail").eq("kind", "rollout_down").gte("first_seen_at", since).limit(500),
  ]);
  if (e1) throw new Error(e1.message);
  // 戻しの知らせが読めなくても、行の set_by="rollout-watch" で見分けられる（候補は出す）
  const rb: RollbackRecord[] = e2 ? [] : ((an ?? []) as Array<{ first_seen_at: string; detail: { switch?: string; from?: string; to?: string } | null }>)
    .filter((a) => a.detail?.switch)
    .map((a) => ({ switch_name: String(a.detail!.switch), at: a.first_seen_at, from: a.detail?.from ?? null, to: a.detail?.to ?? null }));
  return stageUpCandidates((ro ?? []) as OverrideRow[], nowMs, rb);
}

if (process.argv[1] && /stage-up-candidates-load\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  (async () => {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    console.log(stageUpMorningLines(await runStageUpCandidates(sb), { withSql: !process.argv.includes("--no-sql") }).join("\n"));
  })().catch((e) => { console.error(e); process.exit(1); });
}
