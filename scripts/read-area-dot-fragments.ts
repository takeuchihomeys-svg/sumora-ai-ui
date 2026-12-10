// scripts/read-area-dot-fragments.ts — エリアの列の「・」の切れ端を全顧客で数える（台帳 #1079・2026-12-10 作業員L2・読むだけ・LLM なし）
//   実行: npx tsx --env-file=.env.local scripts/read-area-dot-fragments.ts [--show=10]
//   property_customers.desired_area を readArea に通し、CONDITION_TIERS_AREA_DOT_TRIM の off／on で
//   エリアの節の字が「・」を含む（切れ端・並びのまま）数と、変わる人を出す。名前は出さない（id8 と字だけ）。
//   CONDITION_TIERS_AREA_EXAMPLES は本番と同じ all で読む（--examples=off で off）
import { createClient } from "@supabase/supabase-js";
import { readArea } from "../app/lib/condition-tiers";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });
  const rows: Array<{ id: string; desired_area: string | null }> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("property_customers").select("id, desired_area").not("desired_area", "is", null).range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as typeof rows));
    if ((data ?? []).length < 1000) break;
  }
  const show = Number(arg("show", "10")) || 10;
  const examples = arg("examples", "on");
  const envOf = (dot: "on" | "off") => ({ CONDITION_TIERS_AREA_EXAMPLES: examples, CONDITION_TIERS_AREA_DOT_TRIM: dot, AREA_LISTED_WITH_PHRASES: "on" });
  const texts = (t: string, dot: "on" | "off") => readArea(t, envOf(dot)).parts.filter((p) => p.item === "area").map((p) => `${p.strength}:${p.text}`);
  let n = 0, offFrag = 0, onFrag = 0, offLead = 0, onLead = 0, changed = 0;
  const shown: string[] = [];
  for (const r of rows) {
    const t = String(r.desired_area ?? "").trim();
    if (!t) continue;
    n++;
    const a = texts(t, "off"), b = texts(t, "on");
    const frag = (xs: string[]) => xs.filter((x) => x.slice(x.indexOf(":") + 1).includes("・")).length;
    const lead = (xs: string[]) => xs.filter((x) => x.slice(x.indexOf(":") + 1).startsWith("・")).length;
    if (frag(a)) offFrag++; if (frag(b)) onFrag++; if (lead(a)) offLead++; if (lead(b)) onLead++;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      changed++;
      if (shown.length < show) shown.push(`- ${r.id.slice(0, 8)}\n    off: ${a.join(" ｜ ").slice(0, 300)}\n    on : ${b.join(" ｜ ").slice(0, 300)}`);
    }
  }
  console.log(`エリアの列のある顧客 ${n}（EXAMPLES=${examples}）`);
  console.log(`  節の字に「・」が残る人: off ${offFrag} → on ${onFrag}`);
  console.log(`  節の字が「・」で始まる人: off ${offLead} → on ${onLead}`);
  console.log(`  on で節が変わる人: ${changed}`);
  if (shown.length) console.log(shown.join("\n"));
})().catch((e) => { console.error(e); process.exit(1); });
