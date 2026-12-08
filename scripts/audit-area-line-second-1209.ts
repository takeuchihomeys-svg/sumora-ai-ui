// scripts/audit-area-line-second-1209.ts — 駅＋沿線で書いた人の第二のエリア（from line・AREA_SECOND_TIER の中）が何人に効くかの数え（読むだけ・作業員D・2026-12-09 未明・竹内さんの決め）
// 使い方: npx tsx --env-file=.env.local scripts/audit-area-line-second-1209.ts
import { createClient } from "@supabase/supabase-js";
import { buildConditionTiers, type ConditionTiers } from "../app/lib/condition-tiers";
import { lineSecondStationsOf } from "../app/lib/area-second-tier";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
(async () => {
  const idx = await loadStationTokenIndex(db as never);
  const { data } = await db.from("property_customers").select("id, desired_area, other_requests").not("desired_area", "is", null).limit(2000);
  let n = 0, both = 0, firstHasLine = 0;
  for (const r of (data ?? []) as Array<{ id: string; desired_area: string; other_requests: string | null }>) {
    const orig = (String(r.other_requests ?? "").split("\n").find((l) => l.startsWith("エリアの元の言い方: ")) ?? "").replace("エリアの元の言い方: ", "") || r.desired_area;
    const x = buildConditionTiers({ columns: { desired_area: orig }, env: { PROPERTY_CONDITION_TIERS: "on", CONDITION_TIERS_AREA_EXAMPLES: "on", AREA_LISTED_WITH_PHRASES: "on" } }) as ConditionTiers;
    const ln = lineSecondStationsOf(orig, idx!);
    if (!ln) continue;
    n++;
    const first = new Set(x.area?.stations ?? []);
    const extra = ln.stations.filter((s) => !first.has(s) && !ln.base.includes(s));
    const kinds = (x.area?.phrases ?? []).map((p) => p.kind).join(",");
    if (kinds.includes("line")) firstHasLine++;
    if (extra.length) both++;
    console.log(`${r.id.slice(0, 8)}「${orig.slice(0, 40)}」 第一${first.size}駅（${kinds}）→ 沿線8駅 ${ln.stations.length}・第一の外 ${extra.length}${extra.length ? `（${extra.slice(0, 8).join("・")}）` : ""}`);
  }
  console.log(`駅＋沿線の人 ${n}・第一が沿線の全駅を持つ ${firstHasLine}・第二に足す駅がある ${both}`);
})();
