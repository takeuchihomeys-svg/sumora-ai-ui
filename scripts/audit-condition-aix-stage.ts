// scripts/audit-condition-aix-stage.ts — 条件の欄ごとに「希望あり・AIX ツールの採点に入った割合」（読むだけ・LLM なし・軽い読み）
//
// 2026-12-08 作業員C（竹内さんの決定 12/08「お客様の条件の欄は全部 AIX ツールの採点・判断に届かせる」P1・統括役の頼み④）
//   読む物: property_pickups（直近 N 日・property_customer_id と reason_codes だけ）・property_customers（その行のお客様だけ）・conversations（外れの例の頭8字）
//   書く物: <exam-cache>/condition-aix-stage.json（{ day, days, rows:[{field, leaf, wish, hit, rate}], weak:[…], examples }）
//     毎朝の一致の数（quality_daily の condition:match:<欄>:aix）は L2 の条件の地図が書く（二重にしない）・弱い葉の台帳も L2 の weak-leaf の口から。
//     ここは欄ごとに「採点に入った値」の数を出すだけ（app/lib/condition-aix-stage.ts の表と数え方の1か所）
// 実行: npx tsx --env-file=.env.local scripts/audit-condition-aix-stage.ts [--days=30] [--write]
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { aixLeafKey, aixStageOf, aixStageRates, wishOfCustomer, type ConditionField, type CustomerCols } from "../app/lib/condition-aix-stage";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** 弱い欄の線: 希望が 20行以上あって、採点に入った割合が 0.9 未満 */
export const WEAK_LINE = { minWish: 20, maxRate: 0.9 } as const;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const days = Number(arg("days", "30"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const pk: Array<{ property_customer_id: string | null; reason_codes: string[] | null }> = [];
  for (let off = 0; off < 20_000; off += 1000) {
    const { data, error } = await sb.from("property_pickups").select("property_customer_id, reason_codes").gte("created_at", since).not("property_customer_id", "is", null).order("id").range(off, off + 999);
    if (error) throw new Error(`property_pickups: ${error.message}`);
    pk.push(...((data ?? []) as typeof pk));
    if ((data ?? []).length < 1000) break;
  }
  const ids = [...new Set(pk.map((r) => r.property_customer_id!).filter(Boolean))];
  const cust = new Map<string, CustomerCols>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("property_customers").select("id, rent_max, max_rent, walk_minutes, floor_plan, layout, floor_area_min, building_age, desired_area, commute_station, move_in_time, initial_cost_limit, preferences, ng_points, other_requests, additional_conditions, requirement_strength, condition_tiers").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`property_customers: ${error.message}`);
    for (const c of (data ?? []) as Array<CustomerCols & { id: string }>) cust.set(c.id, c);
  }
  const rows = pk.map((r) => ({ pc: r.property_customer_id!, wish: wishOfCustomer(cust.get(r.property_customer_id!) ?? {}), reasonCodes: r.reason_codes }));
  const rates = aixStageRates(rows).map((x) => ({ ...x, leaf: aixLeafKey(x.field) }));
  const weak = rates.filter((x) => x.wish >= WEAK_LINE.minWish && x.rate != null && x.rate < WEAK_LINE.maxRate);
  // 外れの例（欄ごとに3つまで・会話 id 頭8字だけ・名前は出さない）
  const missPc = new Map<ConditionField, string[]>();
  for (const w of weak) missPc.set(w.field, [...new Set(rows.filter((r) => r.wish[w.field] && aixStageOf(w.field, r.reasonCodes).length === 0).map((r) => r.pc))].slice(0, 3));
  const allPc = [...new Set([...missPc.values()].flat())];
  const conv8 = new Map<string, string>();
  if (allPc.length) {
    const { data } = await sb.from("conversations").select("id, property_customer_id").in("property_customer_id", allPc);
    for (const c of (data ?? []) as Array<{ id: string; property_customer_id: string }>) conv8.set(c.property_customer_id, c.id.slice(0, 8));
  }
  const examples = Object.fromEntries([...missPc].map(([f, pcs]) => [f, pcs.map((p) => conv8.get(p) ?? "（会話なし）")]));
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  for (const x of rates) console.log(`${x.field.padEnd(13)} 希望 ${String(x.wish).padStart(5)}・採点に入った ${String(x.hit).padStart(5)}・割合 ${x.rate ?? "-"}${weak.includes(x) ? `・弱い（例 ${(examples[x.field] ?? []).join(",")}）` : ""}`);
  if (argv.includes("--write")) {
    const out = join(examCacheRoot(), "condition-aix-stage.json");
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), day, days, rows: rates, weak: weak.map((w) => ({ field: w.field, leaf: w.leaf, wish: w.wish, hit: w.hit, rate: w.rate, examples: examples[w.field] ?? [] })) }, null, 1));
    console.log(`→ ${out}`);
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
