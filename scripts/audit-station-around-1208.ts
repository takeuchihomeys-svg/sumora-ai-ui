// scripts/audit-station-around-1208.ts — 「〇〇駅周辺」→その駅と隣の駅（STATION_AROUND_ADJ）を本番の desired_area 全件に当てて前後を見る（読むだけ・作業員D・2026-12-08 夕）
//
// 前: DESIRED_AREA_STATIONS_STORE on・AREA_TOWN_STATIONS on・STATION_AROUND_ADJ off／後: STATION_AROUND_ADJ も on。駅の表は今の station_map と line_stations（DB には書かない）。
// 確かめ: 周辺の駅が出した駅に入るか（黙って落ちる 0）・隣の駅がどの路線の前後か（目で読む）・二度処理で変わらないか。
// 使い方: npx tsx --env-file=.env.local scripts/audit-station-around-1208.ts [--all]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { storeDesiredAreaStations, stationAroundStations } from "../app/lib/desired-area-stations";
import { buildStationTokenIndex, stationTokenOf, type StationMapRow } from "../app/lib/station-token-index";
import { normStation } from "../app/lib/osaka-geo";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;
async function all<T>(table: string, cols: string): Promise<T[]> {
  const rows: T[] = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from(table).select(cols).range(f, f + 999); if (error) throw new Error(error.message); rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
  return rows;
}
const AROUND = /^(.+?)駅?(周辺|付近|辺り|あたり|近辺|近く|界隈)$/;
async function main() {
  const sm = await all<StationMapRow>("station_map", "token, confidence, source, realpro_lines");
  const ls = await all<{ line_name: string; station_name: string; order_idx: number }>("line_stations", "line_name, station_name, order_idx");
  const lineOrder: Record<string, string[]> = {};
  for (const r of [...ls].sort((a, b) => a.order_idx - b.order_idx)) (lineOrder[r.line_name] ??= []).push(r.station_name);
  const idx = { ...buildStationTokenIndex(sm), lineOrder };
  const k = (x: string) => normStation(x) || x;
  const why = (tok: string) => Object.entries(lineOrder).flatMap(([ln, st]) => { const i = st.findIndex((x) => k(x) === k(tok)); return i < 0 ? [] : [`${ln}[${st[i - 1] ?? "端"}|${st[i]}|${st[i + 1] ?? "端"}]`]; }).join(" ");
  const pcs = await all<{ id: string; desired_area: string | null; other_requests: string | null }>("property_customers", "id, desired_area, other_requests");
  const BEFORE = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on", STATION_AROUND_ADJ: "off" }, AFTER = { ...BEFORE, STATION_AROUND_ADJ: "on" };
  let rows = 0, aroundRows = 0, changed = 0, dropped = 0, notIdem = 0, kept = 0;
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue; rows++;
    const parts = raw.split(/[・、,，\/／\s()（）]+/).map((x) => x.trim()).filter(Boolean).filter((x) => AROUND.test(x));
    const b = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: raw }, { other_requests: p.other_requests }, idx, BEFORE);
    const a = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: raw }, { other_requests: p.other_requests }, idx, AFTER);
    if (parts.length) aroundRows++;
    const diff = b.to !== a.to || b.kind !== a.kind;
    if (diff) changed++; else if (parts.length) kept++;
    const drop: string[] = [];
    if (diff && a.to) { const outs = new Set([...a.to.split("・"), ...a.unread]); for (const x of parts) for (const s of stationAroundStations(x, idx) ?? []) if (!outs.has(s)) drop.push(s); }
    if (drop.length) dropped++;
    if (a.changed && a.to && a.to !== raw) { const again = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: a.to }, { other_requests: a.updates.other_requests }, idx, AFTER); if (again.changed && again.to !== a.to) notIdem++; }
    if (!(process.argv.includes("--all") ? parts.length : diff)) continue;
    console.log(`${p.id.slice(0, 8)}「${raw.slice(0, 70)}」\n   前: ${b.kind ?? "-"} ${b.to ?? ""}\n   後: ${a.kind ?? "-"} ${a.to ?? ""}${a.unread.length ? ` 読めず:${a.unread.join("・")}` : ""}${drop.length ? `  ★落ち:${drop.join(",")}` : ""}`);
    for (const x of parts) { const base = x.match(AROUND)![1]; const tok = stationTokenOf(base, idx); console.log(`     ${x} → ${tok ?? "駅に当たらない"}${tok ? `  ${why(tok)}` : ""}`); }
  }
  console.log(`\n件数 ${rows}・周辺の区切りのある行 ${aroundRows}（変わらない ${kept}）・前と後で変わる ${changed}・黙って落ちる駅のある行 ${dropped}・二度処理で変わる ${notIdem}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
