// scripts/audit-deposit-key-fill.ts — DEPOSIT_KEY_FILL（案1・案2）を過去の候補に当て、埋めた値と元のセルを並べる（読むだけ・DB に書かない・LLM なし）
//   2026-12-10 作業員F（統括役の頼み: 埋めた値を数十件、元のセルと目で照らして誤り0）
//   npx tsx --env-file=.env.local scripts/audit-deposit-key-fill.ts [--days=90] [--show=40]
import { createClient } from "@supabase/supabase-js";
import { fillDepositKey } from "../app/lib/deposit-key-fill";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const days = Number(arg("days", "90"));
const show = Number(arg("show", "40"));
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "");
const ON = { DEPOSIT_KEY_FILL: "on" };
type C = Record<string, unknown> & { src?: Record<string, string> };

async function main() {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const stats: Record<string, Record<string, number>> = {};
  const samples: Record<string, string[]> = { realpro: [], itandi: [], hosho: [] };
  for (let from = 0; ; from += 40) {
    let data: unknown[] | null = null, error: { message: string } | null = null;
    for (let t = 0; t < 4; t++) { try { ({ data, error } = await sb.from("property_candidate_pools").select("id, site, candidates").gte("sent_at", since).order("id").range(from, from + 39)); break; } catch (e) { if (t === 3) throw e; } }
    if (error) throw new Error(error.message);
    if (!data?.length) break;
    for (const p of data as Array<{ id: number; site: string; candidates: unknown }>) {
      const arr = Array.isArray(p.candidates) ? (p.candidates as C[]) : [];
      const st = (stats[p.site] ??= { cands: 0, before_known: 0, after_known: 0, zz_after: 0, filled_cells: 0, filled_yen: 0, hosho_guard: 0 });
      for (const c0 of arr) {
        st.cands++;
        const known = (c: C) => typeof c.deposit_months === "number" && typeof c.key_money_months === "number";
        if (known(c0)) st.before_known++;
        const c: C = { ...c0, src: {} };
        const f = fillDepositKey(c, ON);
        if (known(c)) st.after_known++;
        if (c.deposit_months === 0 && c.key_money_months === 0) st.zz_after++;
        if (Object.values(c.src ?? {}).includes("cells_head")) st.filled_cells++;
        if (Object.values(c.src ?? {}).includes("yen_rent")) st.filled_yen++;
        const head = typeof c0.head === "string" ? JSON.parse(c0.head as string) as string[] : (c0.head as string[] | undefined);
        const i = head?.findIndex((x) => x === "敷金礼金") ?? -1, j = head?.findIndex((x) => /^保証金/.test(x)) ?? -1;
        const cells = c0.cells as string[] | undefined;
        const line = `${String(c0.name ?? "").slice(0, 14)}｜敷金礼金「${i >= 0 ? cells?.[i] : ""}」保証金「${j >= 0 ? cells?.[j] : ""}」家賃 ${c0.rent ?? "-"}・円 敷${c0.deposit_yen ?? "-"} 礼${c0.key_money_yen ?? "-"} → 敷 ${c.deposit_months ?? "空"}・礼 ${c.key_money_months ?? "空"}（${f.join(",")}）`;
        if (f.length && j >= 0 && /[1-9]/.test(String(cells?.[j] ?? "")) ) { st.hosho_guard++; if (samples.hosho.length < 15) samples.hosho.push(line); }
        else if (f.length && p.site === "realpro" && Math.random() < 0.01 && samples.realpro.length < show) samples.realpro.push(line);
        else if (f.length && p.site === "itandi" && Math.random() < 0.08 && samples.itandi.length < 25) samples.itandi.push(line);
      }
    }
  }
  console.log(`期間 ${days}日`);
  for (const [s, v] of Object.entries(stats)) console.log(`${s}: ${JSON.stringify(v)}`);
  for (const [k, v] of Object.entries(samples)) { console.log(`\n■ ${k}（${v.length}件）`); for (const l of v) console.log(`  ${l}`); }
}
main().catch((e) => { console.error(e); process.exit(1); });
