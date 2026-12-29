// scripts/precog-rate.ts — 第2の竹内の先回りの率（台帳 #2094・柱7・LLM 0）。既定は読むだけ・--write の時だけ quality_daily に1行
//   npx tsx --env-file=.env.local scripts/precog-rate.ts [--days=30] [--tau=0.3] [--samples=20] [--write]
// 2026-12-30 統括役（竹内さん 12/29 23時台・12/30 0時台・KB 36f1b051・74acc18d）: 決めと形は scripts/lib/precog-rate.ts の頭の注。
//   読む: owner_pointers（指摘・days 日）・work_items（題だけ・found_gap と流れの点検の行・days＋30 日）・brain_weaknesses（題と症状・同じ日数）。
//   台帳の行は題だけ見る（next_step は後から書き足されるので、指摘の後の言葉で当たりにしない）。
//   --samples=<N>: τ を決める見本（線のすぐ上の当たり N 本・すぐ下の外れ N 本）を印字する（画面だけ・どこにも書かない）
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { PRECOG_LOOKBACK_DAYS, PRECOG_METRIC, PRECOG_TAU, precogRateOf, type PrecogPointer, type PrecogPrior } from "./lib/precog-rate";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const D = 86_400_000;
const FLOW_PREFIX = "改善の流れの詰まり: ";
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const head = (s: string | null | undefined, n: number) => [...String(s ?? "").replace(/\s+/g, " ")].slice(0, n).join("");

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const days = Number(arg("days", "30")) || 30, tau = arg("tau") ? Number(arg("tau")) : PRECOG_TAU, nowMs = Date.now();
  const since = new Date(nowMs - days * D).toISOString(), priorSince = new Date(nowMs - (days + PRECOG_LOOKBACK_DAYS) * D).toISOString();
  const pointers = await fetchAllRows<PrecogPointer & { quote: string | null }>((a, b) => sb.from("owner_pointers").select("id,said_at,quote,kinds,areas,work_item_ids").gte("said_at", since).order("id").range(a, b), { label: "owner_pointers" });
  type WI = { id: number; title: string | null; origin: string | null; created_at: string };
  const wis = await fetchAllRows<WI>((a, b) => sb.from("work_items").select("id,title,origin,created_at").gte("created_at", priorSince).order("id").range(a, b), { label: "work_items" });
  type BW = { id: number; title: string | null; symptom: string | null; first_seen: string | null; created_at: string };
  const bws = await fetchAllRows<BW>((a, b) => sb.from("brain_weaknesses").select("id,title,symptom,first_seen,created_at").gte("created_at", priorSince).order("id").range(a, b), { label: "brain_weaknesses" });
  const priors: PrecogPrior[] = [
    ...wis.filter((w) => String(w.title ?? "").startsWith(FLOW_PREFIX)).map((w): PrecogPrior => ({ src: "flow_red", id: w.id, at: w.created_at, text: String(w.title) })),
    ...wis.filter((w) => w.origin === "found_gap" && !String(w.title ?? "").startsWith(FLOW_PREFIX)).map((w): PrecogPrior => ({ src: "found_gap", id: w.id, at: w.created_at, text: String(w.title ?? "") })),
    ...bws.map((w): PrecogPrior => ({ src: "weakness", id: w.id, at: w.first_seen ?? w.created_at, text: `${w.title ?? ""} ${w.symptom ?? ""}` })),
  ];
  const r = precogRateOf(pointers, priors, { tau });
  console.log(`先回りの率（${days}日・τ ${tau}）: ${r.pct ?? "-"}%（当たり ${r.hits}／分母 ${r.n}・束ねた指摘 ${r.units}・元の指摘 ${pointers.length}本）`);
  console.log(`  当たりの出どころ: 台帳の弱い所 ${r.bySrc.found_gap}・弱い所の表 ${r.bySrc.weakness}・流れの赤 ${r.bySrc.flow_red}｜照らした行: 台帳の弱い所 ${priors.filter((p) => p.src === "found_gap").length}・弱い所の表 ${bws.length}・流れの行 ${priors.filter((p) => p.src === "flow_red").length}`);
  const missKinds = new Map<string, number>();
  for (const m of r.missList) for (const k of m.kinds) missKinds.set(k, (missKinds.get(k) ?? 0) + 1);
  console.log(`  外れの型: ${[...missKinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`);
  const nSample = Number(arg("samples", "0")) || 0;
  if (nSample > 0) {
    const quoteOf = new Map(pointers.map((p) => [p.id, p.quote]));
    const textOf = new Map(priors.map((p) => [`${p.src}:${p.id}`, p.text]));
    console.log(`\n■ 線のすぐ上の当たり（低い順 ${nSample}本）`);
    for (const h of [...r.hitList].sort((a, b) => a.best.sim - b.best.sim).slice(0, nSample)) console.log(`- P${h.ids[0]}（${h.best.sim.toFixed(2)}・${h.best.src} #${h.best.id}）「${head(quoteOf.get(h.ids[0]), 60)}」⇔「${head(textOf.get(`${h.best.src}:${h.best.id}`), 60)}」`);
    console.log(`\n■ 線のすぐ下の外れ（高い順 ${nSample}本）`);
    for (const m of [...r.missList].filter((x) => x.best).sort((a, b) => (b.best?.sim ?? 0) - (a.best?.sim ?? 0)).slice(0, nSample)) console.log(`- P${m.ids[0]}（${m.best!.sim.toFixed(2)}・${m.best!.src} #${m.best!.id}）「${head(quoteOf.get(m.ids[0]), 60)}」⇔「${head(textOf.get(`${m.best!.src}:${m.best!.id}`), 60)}」`);
  }
  if (!flag("write")) { console.log("\n（読むだけ・--write で quality_daily に1行）"); return; }
  if (r.pct === null) { console.log("分母 0＝書かない"); return; }
  const row = {
    day: jstDay(nowMs), metric: PRECOG_METRIC, scope: "all", value: r.pct, n: r.n, source: "scripts/precog-rate.ts",
    detail: { v: 1, tau, days, units: r.units, hits: r.hits, bySrc: r.bySrc, missKinds: Object.fromEntries(missKinds), hitIds: r.hitList.slice(0, 40).map((h) => h.ids[0]), missIds: r.missList.slice(0, 60).map((m) => m.ids[0]) },
  };
  const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
  if (error) throw new Error(error.message);
  console.log(`quality_daily に書いた: ${row.day} ${PRECOG_METRIC} ${r.pct}%（n ${r.n}）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
