// scripts/audit-vision-sent-vs-ext-1209.ts — スタッフが送った物件（照合できなかった＝source vision）が拡張の物件と重ならない訳（読むだけ・LLM なし・作業員D・2026-12-09 未明・統括役の頼み）
//   1件ごとに: ①その物件名が拡張の物件（property_pickups・全お客様・120日）に一度でも出たか ②送る前14日にそのお客様の検索（search_audits）があったか
//   ③検索があれば、直前の検索の条件（駅・家賃・間取り）と送った物件（sent_image_properties.facts の駅・間取り・sent_properties.rent）の違い ④送った後7日に条件が変わったか
//   訳は1件に1つ（上から順に当てる）。会話は頭8字・物件名は出さない
// 使い方: npx tsx --env-file=.env.local scripts/audit-vision-sent-vs-ext-1209.ts [--days=30] [--source=vision]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const days = Number(arg("days") ?? 30), src = arg("source") ?? "vision";
const nk = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/[\s　・･\-－ー〜~()（）]/g, "").toLowerCase();
const ns = (s: unknown) => String(s ?? "").normalize("NFKC").replace(/駅$/, "").replace(/ヶ/g, "ケ").trim();
const plansOf = (s: unknown) => [...new Set((String(s ?? "").normalize("NFKC").toUpperCase().match(/\d?(?:SLDK|LDK|SDK|DK|K|R)/g) ?? []).map((x) => (/^\d/.test(x) ? x : `1${x}`)))];

type Sent = { conversation_id: string; property_customer_id: string | null; property_name: string | null; image_url: string | null; sent_at: string; rent: number | null };
type Audit = { property_customer_id: string; created_at: string; status: string | null; intended: Record<string, unknown> | null };
(async () => {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const { data: sentData, error } = await db.from("sent_properties").select("conversation_id, property_customer_id, property_name, image_url, sent_at, rent").eq("source", src).eq("channel", "pickup").eq("delivery", "customer").gte("sent_at", since).limit(2000);
  if (error) throw new Error(error.message);
  const sent = (sentData ?? []) as Sent[];
  const imgs = [...new Set(sent.map((s) => s.image_url).filter((x): x is string => !!x))];
  const facts = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < imgs.length; i += 25) {
    const { data, error: fe } = await db.from("sent_image_properties").select("image_url, facts").in("image_url", imgs.slice(i, i + 25));
    if (fe) throw new Error(`facts: ${fe.message}`);
    for (const r of (data ?? []) as Array<{ image_url: string; facts: Record<string, unknown> | null }>) if (r.facts) facts.set(r.image_url, r.facts);
  }
  // 拡張の物件の名前（全お客様・120日）
  const pk = new Set<string>();
  for (let f = 0; f < 50000; f += 1000) {
    const { data } = await db.from("property_pickups").select("property_name").gte("created_at", new Date(Date.now() - 120 * 864e5).toISOString()).order("id").range(f, f + 999);
    for (const r of (data ?? []) as Array<{ property_name: string | null }>) pk.add(nk(r.property_name));
    if ((data ?? []).length < 1000) break;
  }
  const custs = [...new Set(sent.map((s) => s.property_customer_id).filter((x): x is string => !!x))];
  const audits: Audit[] = [], hist: Array<{ property_customer_id: string; created_at: string; changed_field: string }> = [];
  const pcs = new Map<string, { desired_area: string | null; rent_max: number | null; floor_plan: string | null }>();
  for (let i = 0; i < custs.length; i += 100) {
    const ids = custs.slice(i, i + 100);
    const a = await db.from("search_audits").select("property_customer_id, created_at, status, intended").in("property_customer_id", ids).gte("created_at", new Date(Date.parse(since) - 14 * 864e5).toISOString()).limit(5000);
    audits.push(...((a.data ?? []) as Audit[]));
    const h = await db.from("property_condition_history").select("property_customer_id, created_at, changed_field").in("property_customer_id", ids).in("changed_field", ["desired_area", "rent_max", "floor_plan"]).gte("created_at", since).limit(5000);
    hist.push(...((h.data ?? []) as typeof hist));
    const p = await db.from("property_customers").select("id, desired_area, rent_max, floor_plan").in("id", ids);
    for (const r of (p.data ?? []) as Array<{ id: string; desired_area: string | null; rent_max: number | null; floor_plan: string | null }>) pcs.set(r.id, r);
  }
  const why: Record<string, number> = {}, ex: Record<string, string[]> = {};
  const sub: Record<string, number> = {};
  const seenBy: Record<string, number> = {}, convBy: Record<string, Set<string>> = {};
  let onSite = 0;
  for (const s of sent) {
    const f = facts.get(s.image_url ?? "") ?? {};
    const st = ns(f.station), fp = plansOf(f.floor_plan ?? f.layout), rent = s.rent ?? (typeof f.rent === "number" ? (f.rent as number) : null);
    const t = Date.parse(s.sent_at);
    const seen = pk.has(nk(s.property_name));
    if (seen) onSite++;
    const au = audits.filter((a) => a.property_customer_id === s.property_customer_id && Date.parse(a.created_at) <= t && t - Date.parse(a.created_at) <= 14 * 864e5).sort((a, b) => b.created_at.localeCompare(a.created_at));
    const changedAfter = hist.some((h) => h.property_customer_id === s.property_customer_id && Date.parse(h.created_at) > t && Date.parse(h.created_at) - t <= 7 * 864e5);
    const reasons: string[] = [];
    let k: string;
    if (!s.property_customer_id) k = "お客様の行に結ばれていない";
    else if (!au.length) k = "送る前14日に拡張の検索が無い";
    else {
      const a = au.find((x) => x.status === "finished") ?? au[0];
      const it = a.intended ?? {};
      const sn = Array.isArray(it.station_names) ? (it.station_names as unknown[]).map(ns) : [];
      const mode = String(it.area_mode ?? "");
      const rm = typeof it.rent_max === "number" ? (it.rent_max as number) : null;
      const ifp = plansOf(it.floor_plan);
      if (st && sn.length && mode === "station" && !sn.includes(st)) reasons.push("エリア（送った駅が検索の駅に無い）");
      if (mode !== "station" && st) reasons.push("エリア（区・所在地で検索・駅で判定できない）");
      if (rent != null && rm != null && rent > rm) reasons.push(rent > rm * 1.1 ? "家賃（検索の上限を1割超え）" : "家賃（検索の上限を少し超え）");
      if (fp.length && ifp.length && !fp.some((x) => ifp.includes(x))) reasons.push("間取り（検索の間取りに無い）");
      for (const r of reasons) sub[r] = (sub[r] ?? 0) + 1;
      if (!au.some((x) => x.status === "finished")) k = "検索が終わっていない（abandoned 等）";
      else if (reasons.length) k = reasons[0].startsWith("エリア（送った") ? "エリアの違い（送った駅が検索の駅の外）" : reasons[0].startsWith("家賃") ? "家賃の上限の外" : reasons[0].startsWith("間取り") ? "間取りの違い" : "区・所在地で検索（駅で判定できない）";
      else k = seen ? "条件の内・拡張の台帳にも出た名前（今回の検索の結果に無かった）" : "条件の内・拡張の台帳に一度も出ていない名前（サイトに無い・読みの違い 等）";
    }
    if (changedAfter) sub["送った後7日に条件が変わった"] = (sub["送った後7日に条件が変わった"] ?? 0) + 1;
    why[k] = (why[k] ?? 0) + 1;
    if (seen) seenBy[k] = (seenBy[k] ?? 0) + 1;
    (convBy[k] ??= new Set()).add(s.conversation_id);
    const pc = s.property_customer_id ? pcs.get(s.property_customer_id) : null;
    (ex[k] ??= []).length < 6 && ex[k].push(`${s.conversation_id.slice(0, 8)} ${s.sent_at.slice(5, 10)} 送った:駅${st || "?"}・${fp.join("/") || "?"}・${rent ?? "?"}円｜お客様:${String(pc?.desired_area ?? "").slice(0, 24)}・${pc?.rent_max ?? "?"}・${String(pc?.floor_plan ?? "").slice(0, 12)}${au[0] ? `｜検索:${au[0].status}・駅${Array.isArray(au[0].intended?.station_names) ? (au[0].intended!.station_names as unknown[]).length : 0}・上限${au[0].intended?.rent_max ?? "?"}` : ""}${reasons.length ? `｜${reasons.join("・")}` : ""}${changedAfter ? "｜後で条件変更" : ""}`);
  }
  console.log(`source=${src}・${days}日・送った ${sent.length}件（お客様 ${custs.length}人）・拡張の台帳に一度でも出た名前 ${onSite}`);
  for (const [k, n] of Object.entries(why).sort((a, b) => b[1] - a[1])) { console.log(`■ ${k}: ${n}（会話 ${convBy[k]?.size ?? 0}・拡張の台帳に出た名前 ${seenBy[k] ?? 0}）`); for (const e of ex[k] ?? []) console.log(`    ${e}`); }
  console.log("重なりで数えた印（1件に複数）:", JSON.stringify(sub));
})().catch((e) => { console.error(e); process.exit(1); });
