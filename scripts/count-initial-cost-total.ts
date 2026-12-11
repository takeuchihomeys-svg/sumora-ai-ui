// npx tsx --env-file=.env.local scripts/count-initial-cost-total.ts [--days=30] [--rent-mgmt]
// 2026-12-11 作業員F（Q10・Q5）: 本番の人に当てて変わる人数を数える（読むだけ・DB に書かない・名前は出さない・id は8字）
//   Q10: 初期費用の上限がある方の売上サポの行（property_pickups）で、今の比べ（(敷金＋礼金)×家賃 ＞ 上限×1.2 で保留）と
//        INITIAL_COST_TOTAL（全部の合計 − AD の割引の下の線）の札を比べる。割引は「AD の全額」と「AD と割引の中央値の小さい方」の2つで数える
//   --rent-mgmt: Q5 条件の文から rent_max_includes_mgmt が何になるか（true／false／null）を数える
import { createClient } from "@supabase/supabase-js";
import { parseCostExtras, initialCostTotal, initialCostVerdict, costBrandOf } from "../app/lib/initial-cost-total";
import { rentMgmtFlagFromText } from "../app/lib/rent-mgmt-flag";
import { parsePropertyFacts, fillFactsFromTerms, computeAdYen, DEFAULT_DISCOUNT_YEN } from "../app/lib/property-brain";
import { parseListingTerms } from "../app/lib/listing-terms";

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const days = Number(arg("days") ?? 30);

async function rentMgmt() {
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data, error } = await sb.from("property_customers").select("id, preferences, other_requests").gte("created_at", since).limit(2000);
  if (error) throw error;
  const c = { true: 0, false: 0, null: 0 } as Record<string, number>;
  const ex: string[] = [];
  for (const r of data ?? []) {
    const v = rentMgmtFlagFromText([r.preferences, r.other_requests].filter(Boolean).join("・"));
    c[String(v?.value ?? null)]++;
    if (v?.value === false) ex.push(`${String(r.id).slice(0, 8)} false「${v.quote.slice(0, 30)}」`);
  }
  console.log(`Q5 90日 ${data?.length}人: 管理費込み true ${c.true}・家賃だけ false ${c.false}・言い方なし ${c.null}`);
  ex.forEach((e) => console.log("  " + e));
}

async function initialCost() {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data: custs, error: e1 } = await sb.from("property_customers").select("id, initial_cost_limit").gt("initial_cost_limit", 0);
  if (e1) throw e1;
  const lim = new Map((custs ?? []).map((c) => [String(c.id), Number(c.initial_cost_limit)]));
  const rows: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 50) {
    const { data, error } = await sb.from("property_pickups").select("id, property_customer_id, conversation_id, summary_text, pdf_text, ad_yen, reason_codes")
      .in("property_customer_id", [...lim.keys()]).gte("created_at", since).order("created_at").range(from, from + 49);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < 50) break;
  }
  const convIds = [...new Set(rows.map((r) => r.conversation_id).filter(Boolean) as string[])];
  const acc = new Map<string, string | null>();
  if (convIds.length) {
    const { data } = await sb.from("conversations").select("id, account").in("id", convIds);
    for (const c of data ?? []) acc.set(String(c.id), (c as { account?: string | null }).account ?? null);
  }
  type Tally = { old: Record<string, number>; nw: Record<string, number>; nwMed: Record<string, number>; nw12: Record<string, number>; custOld: Set<string>; custNew: Set<string>; custNewMed: Set<string>; custNew12: Set<string>; unknown: Record<string, number> };
  const t: Tally = { old: {}, nw: {}, nwMed: {}, nw12: {}, custOld: new Set(), custNew: new Set(), custNewMed: new Set(), custNew12: new Set(), unknown: {} };
  const inc = (o: Record<string, number>, k: string) => { o[k] = (o[k] ?? 0) + 1; };
  const examples: string[] = [];
  for (const r of rows) {
    const cid = String(r.property_customer_id);
    const limit = lim.get(cid)!;
    const facts = parsePropertyFacts(String(r.summary_text ?? ""));
    const pdf = (r.pdf_text as string | null) ?? null;
    if (pdf) fillFactsFromTerms(facts, parseListingTerms(pdf));
    if (facts.adYen == null && facts.adMonths == null && r.ad_yen != null) facts.adYen = Number(r.ad_yen);
    const dep = facts.depositMonths, key = facts.keyMoneyMonths;
    // 今の比べ
    let old = "none";
    if (facts.rentYen != null && dep != null && key != null) old = (dep + key) * facts.rentYen > limit * 1.2 ? "OVER" : "WITHIN";
    inc(t.old, old);
    if (old === "OVER") t.custOld.add(cid);
    if (facts.rentYen == null) { inc(t.nw, "none"); inc(t.nwMed, "none"); inc(t.nw12, "none"); continue; }
    const brand = costBrandOf(r.conversation_id ? acc.get(String(r.conversation_id)) ?? null : null);
    const extras = parseCostExtras([facts.rawText, pdf].filter(Boolean).join("\n"), facts.rentYen, facts.rentYen + (facts.adminFeeYen ?? 0));
    const ad = computeAdYen(facts);
    const base = { rentYen: facts.rentYen, adminFeeYen: facts.adminFeeYen ?? null, depositMonths: dep, keyMoneyMonths: key, brand, extras };
    const tot = initialCostTotal({ ...base, adYen: ad })!;
    const v = initialCostVerdict(tot, limit).replace("INITIAL_COST_", "");
    inc(t.nw, v);
    if (v === "OVER_LIMIT") t.custNew.add(cid);
    for (const u of tot.unknown) inc(t.unknown, u);
    // 割引＝AD と割引の中央値（既定 42,000）の小さい方
    const totMed = initialCostTotal({ ...base, adYen: ad == null ? null : Math.min(ad, DEFAULT_DISCOUNT_YEN) })!;
    const vm = initialCostVerdict(totMed, limit).replace("INITIAL_COST_", "");
    inc(t.nwMed, vm);
    if (vm === "OVER_LIMIT") t.custNewMed.add(cid);
    // 上限×1.2 の余裕を残す版
    const v12 = initialCostVerdict(tot, limit * 1.2).replace("INITIAL_COST_", "");
    inc(t.nw12, v12);
    if (v12 === "OVER_LIMIT") t.custNew12.add(cid);
    if ((old === "OVER") !== (v === "OVER_LIMIT") && examples.length < 12) {
      examples.push(`${cid.slice(0, 8)} 上限${limit} 家賃${facts.rentYen}+${facts.adminFeeYen ?? "?"} 敷${dep ?? "?"}礼${key ?? "?"} AD${ad ?? "?"} ${brand ?? "?"} 保証${extras.guarantee?.yen ?? "?"} 鍵${extras.keyExchange?.yen ?? "?"} 保険${extras.insurance?.yen ?? "?"}${extras.insurance?.approx ? "〜" : ""} → 合計${tot.sumKnownYen} 下の線${tot.lowerYen}: 今${old} 新${v}`);
    }
  }
  console.log(`Q10 ${days}日 上限のある方 ${new Set(rows.map((r) => String(r.property_customer_id))).size}人・${rows.length}行`);
  console.log("  今の比べ:", JSON.stringify(t.old), `保留の人 ${t.custOld.size}`);
  console.log("  新（割引＝AD 全額・上限そのまま）:", JSON.stringify(t.nw), `保留の人 ${t.custNew.size}`);
  console.log("  新（割引＝AD 全額・上限×1.2）:", JSON.stringify(t.nw12), `保留の人 ${t.custNew12.size}`);
  console.log("  新（割引＝min(AD, 42,000)）:", JSON.stringify(t.nwMed), `保留の人 ${t.custNewMed.size}`);
  console.log("  読めない項目（行数）:", JSON.stringify(t.unknown));
  const changed = new Set([...t.custOld, ...t.custNew].filter((c) => t.custOld.has(c) !== t.custNew.has(c)));
  console.log(`  保留の有無が変わる人（AD 全額・上限そのまま）: ${changed.size}`);
  examples.forEach((e) => console.log("   " + e));
}

(async () => {
  if (process.argv.includes("--rent-mgmt")) await rentMgmt();
  else await initialCost();
})().catch((e) => { console.error(e); process.exit(1); });
