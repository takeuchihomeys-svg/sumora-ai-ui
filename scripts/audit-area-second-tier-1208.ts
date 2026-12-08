// scripts/audit-area-second-tier-1208.ts — 条件の段の第二のエリア（AREA_SECOND_TIER）の前後（読むだけ・作業員D・2026-12-08 夜）
//   竹内さんの決め 12/08 夕（案B）: お客様が順を書いた時はその通り／駅だけで書いた人は同じ路線の前後1駅／第二から第一を外す／区・市・沿線・どこでもは作らない
//   ① 全員の desired_area（列から作る段）に当てて、第二の駅・区を行ごとに出す（目で読む）。第一（tiers[0] と area）が1字も変わらない事も数える
//   ② 順を書いた会話（LINE の発言）にも当てる（発言は伏せず読むだけ・出すのは id 頭8字と場所の語だけ）
// 使い方: npx tsx --env-file=.env.local scripts/audit-area-second-tier-1208.ts [--all]（--all は第二の無い行も数に入れて出す）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildConditionTiers, type ConditionTiers } from "../app/lib/condition-tiers";
import { areaSecondOf, secondAreaTextsOf, withTierAreas, stationOnlyArea } from "../app/lib/area-second-tier";
import { parseAreaWant } from "../app/lib/area-want";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const PROD = { AREA_PLAN_MORE_FORMS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", CONDITION_TIERS_NEWER_COLUMNS: "on", CONDITION_TIERS_SITES: "on", CONDITION_TIERS_SIZE_PLAN: "on", PROPERTY_CONDITION_TIERS: "on", AREA_LISTED_WITH_PHRASES: "on", AREA_SPLIT_NAME_BOTH: "on" };
Object.assign(process.env, PROD);
const ORDER_CONVS = ["217a4b44-b160-47ae-9381-14b74d621948", "512af5e5-7177-4393-9d94-9db6c18efa99", "0177e9ed-a7bb-4dcd-be32-b04c212ca336", "935fac0a-a3b9-4b3b-a700-9f33252cdab6", "cc657974-b46e-4ba3-9575-04f6ff064af9", "f193d13d-7da3-4460-ae4e-25d9bed5a8e8"];
const ORDER_WORD = /第[一1二2]希望|なければ|無ければ|優先|できれば|出来れば|なくても|妥協|最悪|検討|でも可|も可|ベスト/;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function firstKept(t: ConditionTiers, out: ConditionTiers): boolean {
  const { area: _a, ...t0 } = out.tiers[0];
  return same(t0, t.tiers[0]) && same(out.area, t.area) && same(out.tiers[0].area?.stations, t.area?.stations) && same(out.tiers[0].area?.wards, t.area?.wards);
}

async function main() {
  const idx = await loadStationTokenIndex(db);
  if (!idx?.lineOrder) throw new Error("駅の表が読めない");
  const showAll = process.argv.includes("--all");
  const pcs: Array<{ id: string; desired_area: string | null }> = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from("property_customers").select("id, desired_area").range(f, f + 999); if (error) throw new Error(error.message); pcs.push(...((data ?? []) as typeof pcs)); if (!data || data.length < 1000) break; }
  let rows = 0, kept = 0, adj = 0, ord = 0, none = 0, stationOnly = 0, plus2 = 0;
  console.log("■ ① 全員の desired_area");
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue; rows++;
    const t = buildConditionTiers({ columns: { desired_area: raw }, env: PROD });
    if (!t?.area) { none++; continue; }
    if (stationOnlyArea(raw, t.area.phrases.map((h) => h.kind))) stationOnly++;
    const sec = areaSecondOf(t.area.raw, secondAreaTextsOf(t), t.area, idx);
    const out = withTierAreas(t, sec);
    if (firstKept(t, out)) kept++; else console.log(`  ★第一が変わった ${p.id.slice(0, 8)}`);
    if (!sec) { none++; if (showAll) console.log(`  ${p.id.slice(0, 8)}「${raw.slice(0, 60)}」→ 第二なし`); continue; }
    if (sec.from === "adjacent") adj++; else ord++;
    if (t.tiers.length >= 2) plus2++;
    console.log(`  ${p.id.slice(0, 8)} [${sec.from}]「${raw.slice(0, 70)}」\n     第一: ${t.area.stations.join("・") || "-"}${t.area.wards.length ? ` 区:${t.area.wards.join("・")}` : ""}\n     第二: ${sec.stations.join("・")}${sec.wards.length ? ` 区:${sec.wards.join("・")}` : ""}\n     段: ${out.tiers.map((x) => `${x.rank}(${x.changed.join(",") || "-"}):${x.area?.stations.length ?? 0}駅`).join(" / ")}`);
  }
  console.log(`\n件数 ${rows}・第一が変わらない ${kept}・第二あり ${adj + ord}（前後1駅 ${adj}・お客様の順 ${ord}）・第二なし ${none}・駅だけで書いた ${stationOnly}・間取り等の第二と重なる ${plus2}`);

  console.log("\n■ ② 順を書いた会話（LINE の発言）");
  for (const cid of ORDER_CONVS) {
    const { data: cv } = await db.from("conversations").select("property_customer_id").eq("id", cid).maybeSingle();
    const pcId = (cv as { property_customer_id: string | null } | null)?.property_customer_id ?? null;
    const { data: msgs } = await db.from("messages").select("text").eq("conversation_id", cid).eq("sender", "customer").not("text", "is", null).order("created_at", { ascending: true }).limit(400);
    const texts = ((msgs ?? []) as Array<{ text: string }>).map((m) => m.text).filter((x) => ORDER_WORD.test(x) && x.length < 400).flatMap((x) => x.split(/[。\n！!？?]/)).filter((x) => ORDER_WORD.test(x) && (() => { const w = parseAreaWant(x); return w.stations.length + w.wards.length + w.lines.length + w.regions.length > 0; })());
    const da = pcId ? ((await db.from("property_customers").select("desired_area").eq("id", pcId).maybeSingle()).data as { desired_area: string | null } | null)?.desired_area ?? "" : "";
    // 発言の順の言い方そのものもエリアの言葉として当てる（列が要約で順の言葉を落としている時の確かめ）
    for (const [label, raw, tx] of [["列", da, texts], ...texts.map((x) => ["発言", x, [] as string[]] as const)] as Array<[string, string, string[]]>) {
      if (!raw.trim()) continue;
      const t = buildConditionTiers({ columns: { desired_area: raw }, texts: tx, env: PROD });
      if (!t?.area) { console.log(`  ${cid.slice(0, 8)} ${label}: 段のエリア無し`); continue; }
      const sec = areaSecondOf(t.area.raw, secondAreaTextsOf(t), t.area, idx);
      const out = withTierAreas(t, sec);
      console.log(`  ${cid.slice(0, 8)} ${label}「${raw.replace(/\s+/g, " ").slice(0, 70)}」 第一が変わらない=${firstKept(t, out)}\n     第一: ${t.area.stations.slice(0, 12).join("・") || "-"}${t.area.stations.length > 12 ? `…(${t.area.stations.length})` : ""}\n     第二: ${sec ? `[${sec.from}] ${sec.stations.join("・")}${sec.wards.length ? ` 区:${sec.wards.join("・")}` : ""}` : "なし"}`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
