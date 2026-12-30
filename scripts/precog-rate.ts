// scripts/precog-rate.ts — 第2の竹内の先回りの率（台帳 #2094・柱7）。既定は読むだけ・LLM 0・--write の時だけ quality_daily に1行
//   npx tsx --env-file=.env.local scripts/precog-rate.ts [--days=30] [--tau=0.3] [--samples=20] [--write]
//     [--embed [--tau-embed=0.5]]（v1.2 ②: 埋め込みの近さ・OpenAI text-embedding-3-small・約 $0.003／回・費用は llm_usage_logs に1回ずつ）
//     [--use=v11|v12p|v12e|v12pe]（見本と --write に使う数え方・既定は --embed なら v12pe・無ければ v12p）
// 2026-12-30 統括役（竹内さん 12/29 23時台・12/30 0時台・KB 36f1b051・74acc18d）: 決めと形は scripts/lib/precog-rate.ts の頭の注。
//   読む: owner_pointers（指摘・days 日）・work_items（題だけ・found_gap と流れの点検の行・days＋30 日）・brain_weaknesses（題と症状・同じ日数）。
//   台帳の行は題だけ見る（next_step は後から書き足されるので、指摘の後の言葉で当たりにしない）。
//   --samples=<N>: τ を決める見本（線のすぐ上の当たり N 本・すぐ下の外れ N 本）を印字する（画面だけ・どこにも書かない）
// 2026-12-30 統括役（v1.2・#2094 の手①②）: 4通りの数え方を並べて出す（v1.1＝字の組・分母 弱い型／v1.2 ①＝分母 指摘の言葉だけ／
//   ②＝埋め込みの近さ／①②）。近さの分かれ方（分母の指摘ごとの一番近い行の近さの 25・50・75・90%）も出す＝τ を見本で決める材料
import { createClient } from "@supabase/supabase-js";
import { fetchAllRows } from "./lib/fetch-all-rows";
import { PRECOG_LOOKBACK_DAYS, PRECOG_METRIC, PRECOG_TAU, precogCosine, precogRateOf, precogUnitsOf, type PrecogPointer, type PrecogPrior, type PrecogRate, type PrecogSimOf } from "./lib/precog-rate";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string) => process.argv.includes(`--${k}`);
const D = 86_400_000;
const FLOW_PREFIX = "改善の流れの詰まり: ";
const EMBED_CHARS = 600;
const jstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const head = (s: string | null | undefined, n: number) => [...String(s ?? "").replace(/\s+/g, " ")].slice(0, n).join("");

/** 文ごとの埋め込み（64 文ずつ・1回ごとに費用を llm_usage_logs に1行） */
async function embedAll(texts: string[]): Promise<Map<string, number[]>> {
  const { embedTexts } = await import("../app/lib/design-knowledge-rag-server");
  const { recordAltUsageChecked } = await import("../app/lib/llm-usage-recorder");
  const out = new Map<string, number[]>();
  let tokens = 0, calls = 0, wrote = 0;
  for (let i = 0; i < texts.length; i += 64) {
    const part = texts.slice(i, i + 64);
    const t0 = Date.now();
    const e = await embedTexts(part.map((t) => t.slice(0, EMBED_CHARS)));
    calls++;
    tokens += e.tokens;
    part.forEach((t, j) => { const v = e.vectors[j]; if (v) out.set(t, v); });
    const ok = await recordAltUsageChecked({ model: "text-embedding-3-small", action: "precog_rate_embed", conversationId: null,
      usage: { input_tokens: e.tokens, output_tokens: 0, cache_read_input_tokens: 0 }, status: 200, errorType: null,
      durationMs: Date.now() - t0, sysHead: "【先回りの率の埋め込み】precog-rate #2094", sysKeyFull: null, maxTokens: null });
    if (ok) wrote++;
  }
  console.log(`  埋め込み: ${out.size}/${texts.length} 文・${calls} 回・${tokens} トークン（約 $${((tokens / 1e6) * 0.02).toFixed(4)}）・費用の記録 ${wrote}/${calls} 行`);
  return out;
}

/** 分母の指摘ごとの一番近い行の近さの分かれ方（25・50・75・90%） */
function quantilesOf(r: PrecogRate): string {
  const xs = [...r.hitList.map((h) => h.best.sim), ...r.missList.map((m) => m.best?.sim ?? 0)].sort((a, b) => a - b);
  if (!xs.length) return "-";
  const q = (p: number) => xs[Math.min(xs.length - 1, Math.floor(p * xs.length))].toFixed(2);
  return `25% ${q(0.25)}・50% ${q(0.5)}・75% ${q(0.75)}・90% ${q(0.9)}`;
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL と SUPABASE_SERVICE_ROLE_KEY が要る（--env-file=.env.local）");
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const days = Number(arg("days", "30")) || 30, tau = arg("tau") ? Number(arg("tau")) : PRECOG_TAU, nowMs = Date.now();
  const tauE = arg("tau-embed") ? Number(arg("tau-embed")) : 0.5;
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
  console.log(`読んだ: 指摘 ${pointers.length}本（束ねて ${precogUnitsOf(pointers).length}）・照らす行 台帳の弱い所 ${priors.filter((p) => p.src === "found_gap").length}・弱い所の表 ${bws.length}・流れの行 ${priors.filter((p) => p.src === "flow_red").length}`);
  type Variant = { key: string; label: string; opt: Parameters<typeof precogRateOf>[2] };
  const variants: Variant[] = [
    { key: "v11", label: `v1.1（字の組・分母 弱い型・τ ${tau}）`, opt: { tau } },
    { key: "v12p", label: `v1.2 ①（字の組・分母 指摘の言葉だけ・τ ${tau}）`, opt: { tau, pointerOnly: true } },
  ];
  if (flag("embed")) {
    const units = precogUnitsOf(pointers);
    const texts = [...new Set([...units.map((u) => u.quote), ...priors.map((p) => p.text)].filter((t) => t.trim()))];
    const vec = await embedAll(texts);
    const simOf: PrecogSimOf = (u, r) => precogCosine(vec.get(u.quote), vec.get(r.text));
    variants.push(
      { key: "v12e", label: `v1.2 ②（埋め込み・分母 弱い型・τ ${tauE}）`, opt: { tau: tauE, simOf } },
      { key: "v12pe", label: `v1.2 ①②（埋め込み・分母 指摘の言葉だけ・τ ${tauE}）`, opt: { tau: tauE, pointerOnly: true, simOf } },
    );
  }
  const results = variants.map((v) => ({ ...v, r: precogRateOf(pointers, priors, v.opt) }));
  console.log("\n■ 4通りの数え方");
  for (const x of results) console.log(`- ${x.label}: ${x.r.pct ?? "-"}%（当たり ${x.r.hits}／分母 ${x.r.n}）・出どころ 台帳の弱い所 ${x.r.bySrc.found_gap}・弱い所の表 ${x.r.bySrc.weakness}・流れの赤 ${x.r.bySrc.flow_red}｜一番近い行の近さ ${quantilesOf(x.r)}`);
  const useKey = arg("use") || (flag("embed") ? "v12pe" : "v12p");
  const pick = results.find((x) => x.key === useKey);
  if (!pick) throw new Error(`--use=${useKey} の数え方が無い（${results.map((x) => x.key).join("・")}）`);
  const r = pick.r;
  const missKinds = new Map<string, number>();
  for (const m of r.missList) for (const k of m.kinds) missKinds.set(k, (missKinds.get(k) ?? 0) + 1);
  console.log(`\n見本と書き込みに使う数え方: ${pick.label}｜外れの型: ${[...missKinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join("・") || "なし"}`);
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
    detail: { v: pick.key === "v11" ? 1 : 1.2, variant: pick.key, tau: pick.opt?.tau ?? tau, days, units: r.units, hits: r.hits, bySrc: r.bySrc, missKinds: Object.fromEntries(missKinds), hitIds: r.hitList.slice(0, 40).map((h) => h.ids[0]), missIds: r.missList.slice(0, 60).map((m) => m.ids[0]) },
  };
  const { error } = await sb.from("quality_daily").upsert(row, { onConflict: "day,metric,scope" });
  if (error) throw new Error(error.message);
  console.log(`quality_daily に書いた: ${row.day} ${PRECOG_METRIC} ${r.pct}%（n ${r.n}・${pick.key}）`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
