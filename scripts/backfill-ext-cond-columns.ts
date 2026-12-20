// npx tsx --env-file=<サービスの鍵の .env.local> scripts/backfill-ext-cond-columns.ts [--days=60] [--list] | --apply --ids=<id8,...>
// 2026-12-10 作業員L2: 文にだけある構造・広さを列へ（過去分・一度だけ）。関所の入口は新しく足された文字にしか効かないので今ある行はこの台本で。
//   構造 → structure_types（ext-cond-columns.structureWant・列が空の時だけ）
//   広さ → floor_area_min（作業員F の cond-text-numeric.numericFromText＝「〇㎡以上」の言い切りだけ・帖と「広め」は値にしない・列が空の時だけ）
//   --list（既定）は読むだけ・--apply は --ids を付けた時だけ（今の列が空のままの時だけ書く・property_condition_history に1行）。名前は出さない
import { createClient } from "@supabase/supabase-js";
import { structureFill, softClause } from "../app/lib/ext-cond-columns";
import { numericFromText } from "../app/lib/cond-text-numeric";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const days = Number(arg("days") ?? 60);
const apply = process.argv.includes("--apply");
const ids = (arg("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
if (apply && !ids.length) { console.error("--apply は --ids=<id8,...> と一緒に（目で読んだ行だけ）"); process.exit(1); }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data, error } = await db.from("property_customers").select("id, preferences, other_requests, additional_conditions, ng_points, structure_types, floor_area_min, status").gte("updated_at", since).neq("status", "merged").limit(2000);
  if (error) throw error;
  let rows = 0, st = 0, fa = 0;
  for (const r of (data ?? []) as Array<Record<string, unknown> & { id: string }>) {
    const text = [r.preferences, r.other_requests, r.additional_conditions, r.ng_points].map((x) => String(x ?? "")).join("・");
    const upd: Record<string, unknown> = {};
    const quotes: Record<string, string> = {};
    const s = structureFill(text, {}, r);
    if (s.kinds.length) { Object.assign(upd, s.updates); quotes.structure = s.quotes.structure; st++; }
    if (r.floor_area_min == null || Number(r.floor_area_min) <= 0) {
      const n = numericFromText([r.preferences, r.other_requests, r.additional_conditions].map((x) => String(x ?? "")).join("・"));
      if (n.updates.floor_area_min && !softClause(n.evidence.floor_area_min ?? "")) { upd.floor_area_min = n.updates.floor_area_min; quotes.floor_area = n.evidence.floor_area_min; fa++; }
    }
    if (!Object.keys(upd).length) continue;
    rows++;
    const id8 = r.id.slice(0, 8);
    console.log(`${id8}\t${JSON.stringify(upd)}\t${JSON.stringify(quotes)}`);
    if (apply && ids.includes(id8)) {
      let q = db.from("property_customers").update(upd).eq("id", r.id);
      if ("structure_types" in upd) q = q.is("structure_types", null);
      if ("floor_area_min" in upd) q = r.floor_area_min == null ? q.is("floor_area_min", null) : q.eq("floor_area_min", r.floor_area_min as number);
      const { data: u, error: e } = await q.select("id");
      if (e || !(u ?? []).length) { console.log(`  書けない（変わった・失敗）: ${e?.message ?? "0行"}`); continue; }
      for (const [k, v] of Object.entries(upd)) await db.from("property_condition_history").insert({ property_customer_id: r.id, changed_field: k, old_value: r[k] == null ? null : String(r[k]), new_value: String(v), source_message_id: "ext_cond_columns_backfill" });
      console.log("  書いた");
    }
  }
  console.log(`\n${days}日・${(data ?? []).length}行: 寄せる行 ${rows}（構造 ${st}・広さ ${fa}）${apply ? "" : "・読むだけ"}`);
})();
