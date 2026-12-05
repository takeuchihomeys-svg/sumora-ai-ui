// scripts/find-tier2-aix-turns.ts — 条件の段が2つ以上あるお客様の、物件オススメ・物件確認した の番を探す（読むだけ・LLM なし・2026-12-05 作業員A）
//   試験の写しの問題（AIX_REC_TIERS_FROM_LEDGER・AIX_CHECK_TIERS を測る組）の元を選ぶ。条件の段は今の読み（loadConditionTiers・PROPERTY_CONDITION_TIERS=on）で作る。
//   物件確認した は、同じ会話に送った物件の画像の読み（sent_image_properties.facts.floor_plan）がある番だけ。
//   画面には会話の頭8字・押した時刻・AIX の種類・段の数だけを出す（名前・本文は出さない）
//   実行: npx tsx --env-file=.env.local scripts/find-tier2-aix-turns.ts [--days=30] [--max=120] [--out=<json>]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  process.env.PROPERTY_CONDITION_TIERS = "on";
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { loadConditionTiers } = await import("../app/lib/condition-tiers-server");
  const { isTestConversation } = await import("../app/lib/test-conversations");
  const since = new Date(Date.now() - Number(arg("days", "30")) * 864e5).toISOString();
  const { data: logs } = await sb.from("aix_generate_log").select("created_at, conversation_id, action_type")
    .in("action_type", ["property_recommendation", "property_check_result"]).gte("created_at", since).order("created_at", { ascending: false }).limit(Number(arg("max", "120")) * 3);
  const rows = ((logs ?? []) as Array<{ created_at: string; conversation_id: string | null; action_type: string }>).filter((r) => r.conversation_id && !isTestConversation(r.conversation_id));
  const convs = [...new Set(rows.map((r) => r.conversation_id as string))].slice(0, Number(arg("max", "120")));
  const out: Array<{ conv8: string; conversation_id: string; at: string; action: string; tiers: number; sentPlan: boolean }> = [];
  for (const c of convs) {
    const { data: cv } = await sb.from("conversations").select("property_customer_id, status").eq("id", c).maybeSingle();
    const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id;
    if (!pcId) continue;
    const { data: pc } = await sb.from("property_customers").select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min").eq("id", pcId).maybeSingle();
    if (!pc) continue;
    const t = await loadConditionTiers(sb as never, pc as never).catch(() => null);
    const n = t?.tiers?.length ?? 0;
    if (n < 2) continue;
    const { count } = await sb.from("sent_image_properties").select("image_url", { count: "exact", head: true }).eq("conversation_id", c).not("facts->>floor_plan", "is", null);
    for (const r of rows.filter((x) => x.conversation_id === c)) out.push({ conv8: c.slice(0, 8), conversation_id: c, at: r.created_at, action: r.action_type, tiers: n, sentPlan: (count ?? 0) > 0 });
  }
  const rec = out.filter((o) => o.action === "property_recommendation"), chk = out.filter((o) => o.action === "property_check_result" && o.sentPlan);
  console.log(JSON.stringify({ convs: convs.length, tier2Turns: out.length, rec: rec.length, checkWithSentPlan: chk.length }));
  for (const o of [...rec.slice(0, 10), ...chk.slice(0, 10)]) console.log(`  ${o.action.padEnd(24)} ${o.conv8} ${o.at.slice(0, 16)} 段 ${o.tiers}${o.sentPlan ? "・送った画像の間取りあり" : ""}`);
  if (arg("out", "")) writeFileSync(arg("out", ""), JSON.stringify(out, null, 1));
})().catch((e) => { console.error(e); process.exit(1); });
