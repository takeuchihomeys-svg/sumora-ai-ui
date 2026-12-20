// scripts/audit-area-listed-split-1208.ts — 条件の段の area.stations の前後（読むだけ・作業員D・2026-12-08 夕）
//   ② 言い方（周辺・徒歩N分 等）がある時も同じ欄に並べた駅を足す（AREA_LISTED_WITH_PHRASES）／① 同じ名前の駅（今里）は両方の路線の前後1駅（AREA_SPLIT_NAME_BOTH）
//   前: 両方 off／後: 両方 on。本番の段（AREA_PLAN_MORE_FORMS・CONDITION_TIERS_AREA_EXAMPLES 等 all）を env で再現。足した駅・消えた駅を行ごとに出す（目で読む）
// 使い方: npx tsx --env-file=.env.local scripts/audit-area-listed-split-1208.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildConditionTiers } from "../app/lib/condition-tiers";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
async function all<T>(table: string, cols: string): Promise<T[]> {
  const rows: T[] = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from(table).select(cols).range(f, f + 999); if (error) throw new Error(error.message); rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
  return rows;
}
const PROD = { AREA_PLAN_MORE_FORMS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", CONDITION_TIERS_NEWER_COLUMNS: "on", CONDITION_TIERS_SITES: "on", CONDITION_TIERS_SIZE_PLAN: "on" };
const run = (area: string, on: boolean) => {
  const env = { ...PROD, AREA_LISTED_WITH_PHRASES: on ? "on" : "off", AREA_SPLIT_NAME_BOTH: on ? "on" : "off" };
  const keep = { ...process.env }; Object.assign(process.env, env);
  try { return buildConditionTiers({ columns: { desired_area: area }, env })?.area ?? null; } finally { for (const k of Object.keys(env)) { if (k in keep) process.env[k] = keep[k]; else delete process.env[k]; } }
};
async function main() {
  const pcs = await all<{ id: string; desired_area: string | null }>("property_customers", "id, desired_area");
  let rows = 0, changed = 0, lost = 0;
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue; rows++;
    const b = run(raw, false), a = run(raw, true);
    const bs = b?.stations ?? [], as = a?.stations ?? [];
    const add = as.filter((s) => !bs.includes(s)), gone = bs.filter((s) => !as.includes(s));
    if (!add.length && !gone.length) continue;
    changed++; if (gone.length) lost++;
    console.log(`${p.id.slice(0, 8)}「${raw.slice(0, 80)}」\n   言い方: ${(a?.phrases ?? []).map((h) => h.phrase).join(" / ")}\n   足す: ${add.join("・")}${gone.length ? `  ★消える: ${gone.join("・")}` : ""}\n   後: ${as.join("・")}`);
  }
  console.log(`\n件数 ${rows}・前後で変わる ${changed}・駅が消える行 ${lost}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
