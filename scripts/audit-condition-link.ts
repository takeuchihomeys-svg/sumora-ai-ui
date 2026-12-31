// scripts/audit-condition-link.ts — 物件出しの条件の連携の地図: 段と段の間の届きを数える（作業員L 2代目・2026-12-02・統括役の頼み・LLM なし・DB は読むだけ）
//   段の表と穴・途切れの計算は scripts/lib/condition-link-map.ts。ここは DB の数え（前の --days 日）だけ。
//   読む物（どれも件数と id だけ・本文は読まない）: property_customers（desired_area がある）・search_audits（property_customer_id・intended の駅）・
//     brain_decision_logs（digest.mtk に condition_tiers）・property_pickups（search_conditions がある）・aix_generate_log（conditions_snapshot がある）
//   夜（JST 22時〜翌9時）だけ DB を読む。昼は表の穴だけ出す（--db を付けても読まない）。
//   書く物: <exam-cache>/condition-link.json（gaps＝gap-intake・morning＝朝の1枚）。--write の時だけ quality_daily に condition_link:* を書く（他の表には書かない）
// 実行: npx tsx --env-file=.env.local scripts/audit-condition-link.ts [--db] [--days=7] [--write]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { CONDITION_LINK_STAGES, AIX_TEXT_LEAVES, aixLeafGapsOf, linkHolesOf, linkDropsOf, linkGapsOf, linkQualityRows, linkMorningLine, type StageCount, type CountKey } from "./lib/condition-link-map";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "7"));
const jstH = new Date(Date.now() + 9 * 3_600_000).getUTCHours();
const night = jstH >= 22 || jstH < 9;

(async () => {
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const counts = new Map<CountKey, { n: number | null; unit: string; err?: string }>();
  if (process.argv.includes("--db") && !night) console.log("DB は夜だけ読む（今は昼・表の穴だけ）");
  if (process.argv.includes("--db") && night && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const distinct = (rows: Array<Record<string, unknown>> | null, k: string) => new Set((rows ?? []).map((r) => r[k]).filter((x) => x != null && x !== "")).size;
    const run = async (key: CountKey, unit: string, f: () => Promise<number>) => { try { counts.set(key, { n: await f(), unit }); } catch (e) { counts.set(key, { n: null, unit, err: String(e).slice(0, 120) }); } };
    await run("customers_with_area", "お客様", async () => { const { data, error } = await sb.from("property_customers").select("id").not("desired_area", "is", null).gte("updated_at", since).limit(5000); if (error) throw new Error(error.message); return distinct(data as Array<Record<string, unknown>>, "id"); });
    await run("searched_with_tiers", "お客様", async () => { const { data, error } = await sb.from("search_audits").select("property_customer_id, ct:intended->condition_tiers").gte("created_at", since).limit(10000); if (error) throw new Error(error.message); return distinct(((data ?? []) as Array<Record<string, unknown>>).filter((r) => r.ct != null), "property_customer_id"); });
    await run("searched_with_area_stations", "お客様", async () => { const { data, error } = await sb.from("search_audits").select("property_customer_id, st:intended->condition_tiers->area_stations").gte("created_at", since).limit(10000); if (error) throw new Error(error.message); return distinct(((data ?? []) as Array<Record<string, unknown>>).filter((r) => Array.isArray(r.st) && (r.st as unknown[]).length > 0), "property_customer_id"); });
    await run("second_tier_searches", "回", async () => { const { count, error } = await sb.from("search_audits").select("id", { count: "exact", head: true }).gte("created_at", since).eq("pass", "tier2"); if (error) throw new Error(error.message); return count ?? 0; });
    await run("pickups_with_tier_codes", "回", async () => { const { data, error } = await sb.from("property_pickups").select("reason_codes").gte("created_at", since).limit(5000); if (error) throw new Error(error.message); return ((data ?? []) as Array<{ reason_codes: unknown }>).filter((r) => /\bTIER_(1|2|NONE)\b|JO_UNKNOWN/.test(JSON.stringify(r.reason_codes ?? ""))).length; });
    await run("searched_customers", "お客様", async () => { const { data, error } = await sb.from("search_audits").select("property_customer_id").gte("created_at", since).limit(10000); if (error) throw new Error(error.message); return distinct(data as Array<Record<string, unknown>>, "property_customer_id"); });
    await run("searched_with_stations", "お客様", async () => {
      const { data, error } = await sb.from("search_audits").select("property_customer_id, st:intended->station_names").gte("created_at", since).limit(10000);
      if (error) throw new Error(error.message);
      return distinct(((data ?? []) as Array<Record<string, unknown>>).filter((r) => Array.isArray(r.st) && (r.st as unknown[]).length > 0), "property_customer_id");
    });
    await run("brain_condition_tiers", "番", async () => { const { count, error } = await sb.from("brain_decision_logs").select("id", { count: "exact", head: true }).gte("created_at", since).like("digest->>mtk", "%condition_tiers%"); if (error) throw new Error(error.message); return count ?? 0; });
    await run("pickups_with_conditions", "回", async () => { const { count, error } = await sb.from("property_pickups").select("id", { count: "exact", head: true }).gte("created_at", since).not("search_conditions", "is", null); if (error) throw new Error(error.message); return count ?? 0; });
    await run("aix_pickup_snapshots", "回", async () => { const { count, error } = await sb.from("aix_generate_log").select("id", { count: "exact", head: true }).gte("created_at", since).not("conditions_snapshot", "is", null); if (error) throw new Error(error.message); return count ?? 0; });
  }
  // 段の順に並べる（同じ段に数えが2つある時は両方）
  const stageCounts: StageCount[] = [];
  for (const s of CONDITION_LINK_STAGES) {
    const k = s.mark?.count;
    if (!k) continue;
    const c = counts.get(k);
    stageCounts.push({ key: k, n: c?.n ?? null, unit: c?.unit ?? "?" });
    if (k === "searched_customers") { const c2 = counts.get("searched_with_stations"); stageCounts.push({ key: "searched_with_stations", n: c2?.n ?? null, unit: c2?.unit ?? "?" }); }
  }
  const holes = linkHolesOf();
  const drops = linkDropsOf(stageCounts);
  const gaps = [...linkGapsOf(holes, drops, day), ...aixLeafGapsOf(day)]; // 段12 の葉（作業員A の見つけ）
  const morning = linkMorningLine(stageCounts, drops, holes);
  console.log(morning);
  for (const h of holes) console.log(`  穴 段${h.no}（${h.ja}）: ${h.why}`);
  for (const c of stageCounts) console.log(`  届き ${c.key}: ${c.n ?? "-"}（${c.unit}）${counts.get(c.key as CountKey)?.err ? `・読めない ${counts.get(c.key as CountKey)!.err}` : ""}`);
  for (const l of AIX_TEXT_LEAVES.filter((x) => !x.reached)) console.log(`  段12 の葉が届かない ${l.key}（${l.aix}・${l.part}）: ${l.from} → ${l.to}`);
  for (const d of drops) console.log(`  ${d.from}→${d.to}: ${d.fromN}→${d.toN}（${Math.round(d.rate * 100)}%）`);
  writeFileSync(join(examCacheRoot(), "condition-link.json"), JSON.stringify({ at: new Date().toISOString(), day, days, stages: CONDITION_LINK_STAGES, aixTextLeaves: AIX_TEXT_LEAVES, counts: stageCounts, drops, holes, gaps, morning }, null, 1));
  if (process.argv.includes("--write") && night && stageCounts.some((c) => c.n != null)) {
    const { createClient } = await import("@supabase/supabase-js");
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
    const rows = linkQualityRows(stageCounts, drops, holes, day);
    const { error } = await sb.from("quality_daily").upsert(rows, { onConflict: "day,metric,scope" });
    if (error) { console.error(`quality_daily に書けない: ${error.message}`); process.exitCode = 1; } else console.log(`書いた: quality_daily ${rows.length}行（condition_link:*）`);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
