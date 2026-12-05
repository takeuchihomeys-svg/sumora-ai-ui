// scripts/audit-rec-tiers-multi.ts — 物件オススメの資料が複数件の番に、物件ごとの段の1行（AIX_REC_TIERS_MULTI）を当てる（読むだけ・LLM なし・2026-12-05 作業員A）
//   数える物: 複数件の台帳の番・1行が出る番・見出しの物件（生成の文の🌟の行）が台帳の物件に当たるか・当たった物件の間取りが文の間取りと合うか（誤当ての物差し）
//   画面には会話の頭8字・数だけ（物件名・本文は出さない）。--show で物件ごとの段の1行を出す（物件名は資料の字・お客様の名前は無い）
//   実行: npx tsx --env-file=.env.local scripts/audit-rec-tiers-multi.ts [--days=30] [--show]
import { createClient } from "@supabase/supabase-js";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const nk = (s: string) => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
(async () => {
  process.env.PROPERTY_CONDITION_TIERS = "on";
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
  const { ledgerItemsFitFacts, recTiersMultiLine } = await import("../app/lib/recommend-rooms-jo");
  const { loadConditionTiers } = await import("../app/lib/condition-tiers-server");
  const since = new Date(Date.now() - Number(arg("days", "30")) * 864e5).toISOString();
  const { data } = await sb.from("aix_generate_log").select("created_at, conversation_id, generated_text, ledger:property_details->ledger")
    .eq("action_type", "property_recommendation").gte("created_at", since).order("created_at", { ascending: false }).limit(400);
  const rows = (data ?? []) as Array<{ created_at: string; conversation_id: string | null; generated_text: string | null; ledger: { items?: unknown } | null }>;
  const n = { multi: 0, withLine: 0, headHit: 0, headMiss: 0, planSame: 0, planDiff: 0, planUnknown: 0 };
  const tierCache = new Map<string, unknown>();
  for (const r of rows) {
    const items = ledgerItemsFitFacts(r.ledger, 12);
    if (items.length < 2 || !r.conversation_id) continue;
    n.multi++;
    // 見出しの物件（🌟の行）が台帳の物件に当たるか（物件名の頭4字）
    const head = nk(String(r.generated_text ?? "").split("\n").find((l) => l.includes("🌟")) ?? "");
    // 同じ建物の部屋が並ぶ資料（4部屋とも同じ物件名）がある＝号室まで合う物を先に。物件名だけで当てるのは1件しか無い時だけ
    const byName = items.filter((it) => head.includes(nk(it.name).slice(0, 4)));
    const hit = byName.find((it) => it.room && head.includes(nk(it.room).replace(/号室$/, ""))) ?? (byName.length === 1 ? byName[0] : undefined);
    if (hit) {
      n.headHit++;
      // 文の中に当たった物件の間取りの字があるか（「1LDKより一回り狭い1DK」の様に別の間取りの字も出るので、当たった物件の字があるかで見る）
      const txt = nk(String(r.generated_text ?? "")).toUpperCase();
      const p = nk(hit.plan).toUpperCase();
      if (!/[1-4]S?(?:LDK|DK|K)|ワンルーム|1R/i.test(txt)) n.planUnknown++;
      else if (txt.includes(p)) n.planSame++;
      else n.planDiff++;
    } else n.headMiss++;
    // 段の1行（今のお客様の段で）
    if (!tierCache.has(r.conversation_id)) {
      const { data: cv } = await sb.from("conversations").select("property_customer_id").eq("id", r.conversation_id).maybeSingle();
      const pcId = (cv as { property_customer_id?: string | null } | null)?.property_customer_id;
      const { data: pc } = pcId ? await sb.from("property_customers").select("id, parent_customer_id, desired_area, floor_plan, rent_max, rent_min, building_age, walk_minutes, initial_cost_limit, move_in_time, preferences, ng_points, floor_area_min").eq("id", pcId).maybeSingle() : { data: null };
      tierCache.set(r.conversation_id, pc ? await loadConditionTiers(sb as never, pc as never).catch(() => null) : null);
    }
    const line = recTiersMultiLine(tierCache.get(r.conversation_id) as never, items.slice(0, 4));
    if (line) { n.withLine++; if (process.argv.includes("--show")) console.log(`  ${r.created_at.slice(0, 16)} ${r.conversation_id.slice(0, 8)} 物件 ${items.length}${line.replace(/\n/g, " ")}`); }
  }
  console.log(JSON.stringify({ rows: rows.length, ...n }));
})().catch((e) => { console.error(e); process.exit(1); });
