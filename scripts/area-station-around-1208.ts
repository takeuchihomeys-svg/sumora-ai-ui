// scripts/area-station-around-1208.ts — 「〇〇駅周辺」「なんば周辺」の駅＋周辺を、その駅と隣の駅（line_stations の並びで前後1駅）にする案を本番の desired_area に当てて見る
//   （読むだけ・作業員D・2026-12-08・入れるかは統括役が竹内さんに見せてから。コードの書き換えはまだしない）
// 使い方: npx tsx --env-file=.env.local scripts/area-station-around-1208.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildStationTokenIndex, stationTokenOf, type StationMapRow } from "../app/lib/station-token-index";
import { townWordStations } from "../app/lib/area-town-words";
import { normStation } from "../app/lib/osaka-geo";

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!) as SupabaseClient;
async function all<T>(table: string, cols: string): Promise<T[]> {
  const rows: T[] = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from(table).select(cols).range(f, f + 999); if (error) throw new Error(error.message); rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
  return rows;
}
const AROUND = /^(.+?)駅?(周辺|付近|辺り|あたり|近辺|近く|界隈|エリア|方面)$/;
async function main() {
  const idx = buildStationTokenIndex(await all<StationMapRow>("station_map", "token, confidence, source, realpro_lines"));
  const ls = await all<{ line_name: string; station_name: string; order_idx: number }>("line_stations", "line_name, station_name, order_idx");
  const order: Record<string, string[]> = {};
  for (const r of [...ls].sort((a, b) => a.order_idx - b.order_idx)) (order[r.line_name] ??= []).push(r.station_name);
  const neighbors = (tok: string) => {
    const k = normStation(tok) || tok, out: string[] = [];
    for (const [line, st] of Object.entries(order)) { const i = st.findIndex((x) => (normStation(x) || x) === k); if (i < 0) continue; for (const j of [i - 1, i + 1]) if (st[j]) { const t = stationTokenOf(st[j], idx); if (t && !out.includes(t)) out.push(t); } void line; }
    return out;
  };
  const pcs = await all<{ id: string; desired_area: string | null }>("property_customers", "id, desired_area");
  let n = 0;
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue;
    const parts = raw.split(/[・、,，\/／\s()（）]+/).map((x) => x.trim()).filter(Boolean);
    const hits = parts.map((x) => ({ x, m: x.match(AROUND) })).filter((h) => h.m && !townWordStations(h.x));
    if (!hits.length) continue;
    const lines = hits.map((h) => { const tok = stationTokenOf(h.m![1], idx); return tok ? `${h.x} → ${tok}＋隣 ${neighbors(tok).join("・") || "（並びに無い）"}` : `${h.x} → 駅に当たらない（そのまま）`; });
    n++; console.log(`${p.id.slice(0, 8)}「${raw.slice(0, 70)}」\n   ${lines.join("\n   ")}`);
  }
  console.log(`\n駅＋周辺の言い方のある行 ${n}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
