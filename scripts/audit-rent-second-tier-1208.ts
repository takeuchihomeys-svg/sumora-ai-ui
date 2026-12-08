// scripts/audit-rent-second-tier-1208.ts — 第二希望の家賃（RENT_SECOND_TIER）の全件の前後（読むだけ・作業員D・2026-12-08 夜）
//   竹内さんの決め 12/08 20時: 2つの額を書いた人は第一＝理想の額・第二＝上限の額／1つだけの人は第二＝第一＋1万／必須は作らない
//   本番と同じ材料（latestCustomerMaterial のフォーム・発言・列・フォームより後の列の塗り替え）で off と on の段を作って比べる。
//   数: 第一が変わった数（2つの額の人だけのはず）・第二の家賃ができた数・変な値の数（第二≦第一・第二が第一の1.5倍超・2万未満・30万超）
//   重い読み（お客様ごとに発言を読む）＝22時〜翌8時だけ。書き込みはしない
// 使い方: npx tsx --env-file=.env.local scripts/audit-rent-second-tier-1208.ts [--limit=N]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildConditionTiers, type ConditionTiers } from "../app/lib/condition-tiers";
import { latestCustomerMaterial } from "../app/lib/condition-tiers-server";
import { TIER_COLUMNS } from "../app/lib/condition-tiers-store";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
// 本番の段（rollout_overrides 12/08 20時: PROPERTY_CONDITION_TIERS・CONDITION_TIERS_AREA_EXAMPLES・SIZE_PLAN・NEWER_COLUMNS・SITES・STORE・AREA_PLAN_MORE_FORMS が all）
const PROD = { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", CONDITION_TIERS_SIZE_PLAN: "on", CONDITION_TIERS_NEWER_COLUMNS: "on", AREA_PLAN_MORE_FORMS: "on", AREA_LISTED_WITH_PHRASES: "on", AREA_SPLIT_NAME_BOTH: "on" };
const ON = { ...PROD, RENT_SECOND_TIER: "on" };

type Row = { id: string; parent_customer_id: string | null } & Record<string, unknown>;
async function tiersFor(row: Row, mat: Awaited<ReturnType<typeof latestCustomerMaterial>>, env: Record<string, string>): Promise<ConditionTiers | null> {
  const keep = { ...process.env }; Object.assign(process.env, env);
  try {
    let form = mat.form;
    if (form && mat.formAt) {
      const nw = await import("../app/lib/condition-tiers-newer");
      const ids = [row.id, row.parent_customer_id].filter((x): x is string => !!x);
      const { data: hist } = await db.from("property_condition_history").select("changed_field, new_value, old_value, created_at, source_message_id").in("property_customer_id", ids).in("changed_field", ["desired_area", "floor_plan", "rent_max", "rent_min"]).gt("created_at", mat.formAt).limit(200);
      form = nw.newerColumnsOverForm({ form, formAt: mat.formAt, columns: row as never, history: (hist ?? []) as never }).form;
    }
    return buildConditionTiers({ form, columns: row as never, env, texts: mat.texts, imageTexts: mat.imageTexts });
  } finally { for (const k of Object.keys(env)) { if (k in keep) process.env[k] = keep[k]; else delete process.env[k]; } }
}

async function main() {
  const lim = Number((process.argv.find((a) => a.startsWith("--limit=")) ?? "").split("=")[1] || 0);
  const rows: Row[] = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from("property_customers").select(TIER_COLUMNS).range(f, f + 999); if (error) throw new Error(error.message); rows.push(...((data ?? []) as unknown as Row[])); if (!data || data.length < 1000) break; }
  let n = 0, made = 0, firstChanged = 0, secondMade = 0, strange = 0, noRent = 0, mustSkip = 0, otherTierChanged = 0;
  for (const row of lim ? rows.slice(0, lim) : rows) {
    const mat = await latestCustomerMaterial(db, row.id, row.parent_customer_id ?? null).catch(() => null);
    if (!mat) continue;
    const off = await tiersFor(row, mat, PROD), on = await tiersFor(row, mat, ON);
    n++;
    if (!off || !on) continue;
    made++;
    const f0 = off.tiers[0].rent_max, f1 = on.tiers[0].rent_max;
    const s1 = on.tiers[1]?.changed.includes("rent") ? on.tiers[1].rent_max : null;
    const rentText = on.parts.filter((p) => p.item === "rent").map((p) => p.text).join(" / ").replace(/\s+/g, " ").slice(0, 70);
    if (f0 == null) noRent++;
    if (on.parts.some((p) => p.item === "rent" && p.strength === "must")) mustSkip++;
    // 第一の段の家賃以外は1字も変わらない事
    const { rent_max: _a, line: _l1, ...a0 } = off.tiers[0]; const { rent_max: _b, line: _l2, ...b0 } = on.tiers[0];
    if (JSON.stringify(a0) !== JSON.stringify(b0)) { otherTierChanged++; console.log(`  ★第一の家賃以外が変わった ${row.id.slice(0, 8)}`); }
    if (f0 !== f1) { firstChanged++; console.log(`  第一が変わった ${row.id.slice(0, 8)}「${rentText}」 第一 ${f0}→${f1}・第二 ${s1}`); }
    if (s1 != null) secondMade++;
    const bad = s1 != null && (f1 == null || s1 <= f1 || s1 > f1 * 1.5 || f1 < 20000 || s1 > 300000);
    if (bad || (f1 != null && f1 < 20000)) { strange++; console.log(`  ★変な値 ${row.id.slice(0, 8)}「${rentText}」 第一 ${f1}・第二 ${s1}`); }
    if (f1 != null && s1 == null && !on.parts.some((p) => p.item === "rent" && p.strength === "must")) console.log(`  第二なし ${row.id.slice(0, 8)}「${rentText}」 第一 ${f1}`);
  }
  console.log(`\n件数 ${n}・段あり ${made}・第一の家賃が変わった ${firstChanged}・第一の家賃以外が変わった ${otherTierChanged}・第二の家賃ができた ${secondMade}・変な値 ${strange}・家賃なし ${noRent}・必須で作らない ${mustSkip}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
