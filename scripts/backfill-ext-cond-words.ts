// npx tsx --env-file=<サービスの鍵の .env.local> scripts/backfill-ext-cond-words.ts [--days=60] [--list] | --apply --ids=<id8,id8,...>
// 2026-12-10 作業員L2: EXT_COND_WORDS_FILL の過去分（関所は新しく足された文字にしか効かないので、今ある行は一度だけ寄せる）。
//   --list（既定）: 読むだけ。行ごとに 寄せる種類・当たった節・足した後の preferences の末尾・pet を出す（名前は出さない・id8 だけ）
//   --apply --ids=…: 目で読んだ行だけ書く（--ids なしの apply は断る）。preferences と pet だけ・今の値が読んだ時と同じ時だけ・property_condition_history に1行
import { createClient } from "@supabase/supabase-js";
import { fillFromText } from "../app/lib/ext-cond-words";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const days = Number(arg("days") ?? 60);
const apply = process.argv.includes("--apply");
const ids = (arg("ids") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
if (apply && !ids.length) { console.error("--apply は --ids=<id8,...> と一緒に（目で読んだ行だけ）"); process.exit(1); }
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
(async () => {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const { data, error } = await db.from("property_customers").select("id, preferences, other_requests, ng_points, property_memo, additional_conditions, pet, status").gte("updated_at", since).neq("status", "merged").limit(2000);
  if (error) throw error;
  const counts: Record<string, number> = { shikirei: 0, bath: 0, pet: 0 };
  let rows = 0;
  for (const r of (data ?? []) as Array<Record<string, unknown> & { id: string }>) {
    const text = [r.preferences, r.other_requests, r.additional_conditions].map((x) => String(x ?? "")).join("・");
    const f = fillFromText(text, {}, r);
    if (!f.kinds.length) continue;
    rows++; for (const k of f.kinds) counts[k]++;
    const id8 = r.id.slice(0, 8);
    const pTail = f.updates.preferences != null ? `…${String(f.updates.preferences).slice(-30)}` : "-";
    console.log(`${id8}\t${f.kinds.join("+")}\t${JSON.stringify(f.quotes)}\tpref:${pTail}\tpet:${f.updates.pet ?? "-"}`);
    if (apply && ids.includes(id8)) {
      const upd: Record<string, unknown> = { ...f.updates };
      let q = db.from("property_customers").update(upd).eq("id", r.id);
      q = r.preferences == null ? q.is("preferences", null) : q.eq("preferences", r.preferences as string);
      const { data: u, error: e } = await q.select("id");
      if (e || !(u ?? []).length) { console.log(`  書けない（変わった・失敗）: ${e?.message ?? "0行"}`); continue; }
      for (const [k, v] of Object.entries(upd)) await db.from("property_condition_history").insert({ property_customer_id: r.id, changed_field: k, old_value: k === "pet" ? String(r.pet ?? "") : String(r[k] ?? ""), new_value: String(v), source_message_id: "ext_cond_words_backfill" });
      console.log("  書いた");
    }
  }
  console.log(`\n${days}日・${(data ?? []).length}行: 寄せる行 ${rows}（敷礼 ${counts.shikirei}・バストイレ別 ${counts.bath}・ペット ${counts.pet}）${apply ? "" : "・読むだけ"}`);
})();
