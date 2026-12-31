// scripts/audit-condition-map.ts — 条件の地図の毎朝の物差し（読むだけ・LLM なし・DB は --write の時だけ quality_daily に書く・作業員L 2代目・2026-12-08）
//
//   読む物: search_audits（直近 N 日・site・area_mode・customer_snapshot・intended・property_customer_id）・
//           property_customers（その客の condition_tiers.search_mode だけ）・<exam-cache>/condition-aix-stage.json（作業員C の aix の段）
//   書く物: quality_daily の condition:match:<欄>:<段>[:<サイト>]（一致の割合・n・外れ）。弱い葉（n≥10・90% 未満）は detail.weak と画面に出す
//   重い読みは避ける（夜 22時〜9時に回す・既定 1日）。
// 実行: npx tsx --env-file=.env.local scripts/audit-condition-map.ts [--days=1] [--write]
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { conditionLeafCounts, conditionLeafKey, type ConditionObs, type ConditionFieldName } from "../app/lib/condition-map";
import { auditObs, conditionMetricOf, weakConditionLeaves, CONDITION_MEASURE_V, type AuditLike, type StoredSearchMode } from "../app/lib/condition-map-measure";
import { examCacheRoot } from "./lib/llm-cassette";

const argv = process.argv.slice(2);
const arg = (k: string, d = "") => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;

(async () => {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } });
  const days = Number(arg("days", "1"));
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const audits: Array<AuditLike & { property_customer_id: string | null }> = [];
  for (let off = 0; off < 20_000; off += 1000) {
    const { data, error } = await sb.from("search_audits").select("site, area_mode, created_at, customer_snapshot, intended, property_customer_id").gte("created_at", since).order("id").range(off, off + 999);
    if (error) throw new Error(`search_audits: ${error.message}`);
    audits.push(...((data ?? []) as typeof audits));
    if ((data ?? []).length < 1000) break;
  }
  const ids = [...new Set(audits.map((a) => a.property_customer_id).filter((x): x is string => !!x))];
  const modeOf = new Map<string, StoredSearchMode>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await sb.from("property_customers").select("id, condition_tiers").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(`property_customers: ${error.message}`);
    for (const r of (data ?? []) as Array<{ id: string; condition_tiers: { search_mode?: StoredSearchMode } | null }>) if (r.condition_tiers?.search_mode) modeOf.set(r.id, r.condition_tiers.search_mode);
  }
  const obs: ConditionObs[] = audits.flatMap((a) => auditObs(a, a.property_customer_id ? modeOf.get(a.property_customer_id) : null));
  const rows: Array<{ key: string; n: number; misses: number; rate: number | null }> = conditionLeafCounts(obs);
  // aix の段（作業員C の json・欄の名前は条件の地図の正本と同じ）
  const aixPath = join(examCacheRoot(), "condition-aix-stage.json");
  if (existsSync(aixPath)) {
    const j = JSON.parse(readFileSync(aixPath, "utf8")) as { rows?: Array<{ field: string; wish: number; hit: number }> };
    for (const r of j.rows ?? []) {
      if (!r.wish) continue;
      rows.push({ key: conditionLeafKey(r.field as ConditionFieldName, "aix"), n: r.wish, misses: r.wish - r.hit, rate: Math.round((r.hit / r.wish) * 1000) / 10 });
    }
  }
  const weak = weakConditionLeaves(rows);
  console.log(`検索 ${audits.length}回・観測 ${obs.filter((o) => o.match != null).length}・葉 ${rows.length}・検索の形の決定のある客 ${modeOf.size}`);
  for (const r of rows) console.log(`  ${r.rate ?? "—"}%  n=${r.n} 外れ ${r.misses}  ${r.key}${weak.includes(r) ? "  ← 弱い" : ""}`);
  if (argv.includes("--write")) {
    const jd = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const src = "scripts/audit-condition-map.ts（作業員L 2代目・条件の地図）";
    const qd = rows.flatMap((r) => {
      const metric = conditionMetricOf(r.key);
      return metric ? [{ day: jd, metric, scope: "all", value: r.rate, n: r.n, detail: { leaf: r.key, misses: r.misses, weak: weak.includes(r), v: CONDITION_MEASURE_V }, source: src }] : [];
    });
    if (qd.length) {
      const { error } = await sb.from("quality_daily").upsert(qd, { onConflict: "day,metric,scope" });
      if (error) throw new Error(error.message);
    }
    console.log(`書いた: quality_daily ${qd.length}行（${jd}）・弱い葉 ${weak.length}`);
  }
  process.exitCode = 0; // process.exit は使わない（Windows の 0xC0000409 の落ち・13330ed0b と同じ・晩の鎖で書いた後に落ちた 5回）
})().catch((e) => { console.error(e); process.exit(1); });
