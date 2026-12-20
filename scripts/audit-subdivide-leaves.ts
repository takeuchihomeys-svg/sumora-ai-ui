// scripts/audit-subdivide-leaves.ts — 細かくできる葉（2026-12-07 作業員L 2代目・竹内さん 12/06「細かくしていく仕組化」・統括役の頼み・LLM なし・読むだけ）
//   読む物: 竹内さんの番の照らし（--from=route-progress の json・node／branch／sub1／act）・line_watch_turns（60日・採点済み・verdict）・shadow_brain_runs（7日）
//   書く物: <exam-cache>/subdivide-leaves.json（{ gaps, ready, leaves, at }）＝ gap-intake が gaps を読む・self-improve の朝の1枚が ready の数を読む。DB には書かない
//   決まり（結び・外れ 3件以上・一手 2種類以上・影の遠のき）は scripts/lib/subdivide-leaves.ts の1か所。割れ方の DeepSeek の案（伏せて渡す）は次の段（純関数は用意済み）
//   重い読み（line_watch_turns の60日）なので JST 22〜9時だけ（--force で昼も）
//   実行: npx tsx --env-file=.env.local scripts/audit-subdivide-leaves.ts --from=<route-progress の json> [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { examCacheRoot } from "./lib/llm-cassette";
import { isNightJst } from "./check-windows";
import { joinLeafTurns, leafStatsOf, isSubdivideReady, gapsFromLeafMisses, gapsFromShadowFarther, type RouteRowLite, type LwRowLite } from "./lib/subdivide-leaves";

const arg = (k: string, d = "") => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
(async () => {
  if (!isNightJst() && !process.argv.includes("--force")) { console.log("昼（JST 9〜22時）は回さない（line_watch_turns の60日の読み）。--force で回す"); return; }
  const from = arg("from"); if (!from) { console.log("--from=<route-progress の json> が要る"); return; }
  const rp = (JSON.parse(readFileSync(from, "utf8")) as RouteRowLite[]).filter((r) => r && r.conv && r.at && r.node);
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", { auth: { persistSession: false } });
  const since = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const lw: LwRowLite[] = [];
  for (let off = 0; off < 40_000; off += 1000) {
    const { data, error } = await sb.from("line_watch_turns").select("conversation_id, customer_last_at, verdict").gte("customer_last_at", since).not("evaluated_at", "is", null).order("customer_last_at", { ascending: true }).range(off, off + 999);
    if (error) { console.log(`line_watch_turns を読めない: ${error.message}`); break; }
    const rows = (data ?? []) as Array<{ conversation_id: string; customer_last_at: string | null; verdict: string | null }>;
    lw.push(...rows.map((r) => ({ conv: r.conversation_id, customer_last_at: r.customer_last_at, verdict: r.verdict })));
    if (rows.length < 1000) break;
  }
  const { data: sr } = await sb.from("shadow_brain_runs").select("switch_name, differs, outcome, created_at, provider, marked, error").gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).limit(5000);
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  const turns = joinLeafTurns(lw, rp);
  const leaves = leafStatsOf(turns);
  const ready = leaves.filter(isSubdivideReady);
  const gaps = [...gapsFromLeafMisses(leaves, day), ...gapsFromShadowFarther((sr ?? []) as Parameters<typeof gapsFromShadowFarther>[0], day)];
  console.log(`照らし ${rp.length}番・line_watch ${lw.length}番・結べた ${turns.length}番・葉 ${leaves.length}・外れのある葉 ${leaves.filter((l) => l.miss > 0).length}・細かくできる葉 ${ready.length}・影で遠のいた ${gaps.filter((g) => g.source === "shadow_farther").length}`);
  for (const l of ready.slice(0, 10)) console.log(`- ${l.leaf}: 外れ ${l.miss}/${l.n}・一手 ${l.kinds}種（多いのは ${l.top} ${Math.round(l.share * 100)}%）・例 ${l.convs.join(",")}`);
  if (process.argv.includes("--write")) {
    const out = join(examCacheRoot(), "subdivide-leaves.json");
    writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), day, leaves: leaves.length, ready, gaps }, null, 1));
    console.log(`→ ${out}`);
  }
  process.exitCode = 0;
})().catch((e) => { console.error(e); process.exitCode = 1; });
