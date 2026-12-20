// scripts/audit-desired-area-towns-1208.ts — 町の語→近くの駅（AREA_TOWN_STATIONS）と「難波」の両方入れを、本番の desired_area 全件に当てて前後を見る（読むだけ・作業員D・2026-12-08）
//
// 前: DESIRED_AREA_STATIONS_STORE on・AREA_TOWN_STATIONS off（今の本番の書き換え）／後: 両方 on。
// 駅の表は今の station_map に、案の SQL（scripts/data/station-map-seed-drift-1208.sql）の「なんばを確かな行に」を当てた形で作る（DB には書かない）。
// 確かめ: 町の語ごとに表の駅が全部「出した駅」か「読めなかった駅」に入るか（黙って落ちる駅 0）・二度処理で変わらないか。
// 使い方: npx tsx --env-file=.env.local scripts/audit-desired-area-towns-1208.ts [--all]（--all は変わらない行も出す）
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { storeDesiredAreaStations } from "../app/lib/desired-area-stations";
import { buildStationTokenIndex, type StationMapRow } from "../app/lib/station-token-index";
import { replaceTownWordsWithStations, townWordStations } from "../app/lib/area-town-words";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;
async function all<T>(table: string, cols: string): Promise<T[]> {
  const rows: T[] = [];
  for (let f = 0; ; f += 1000) { const { data, error } = await db.from(table).select(cols).range(f, f + 999); if (error) throw new Error(error.message); rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break; }
  return rows;
}
async function main() {
  const sm = await all<StationMapRow>("station_map", "token, confidence, source, realpro_lines");
  const sim = sm.map((r) => r.token === "なんば" && Number(r.confidence) === 80 ? { ...r, confidence: 90, source: "drift_fix:1208" } : r);
  const ls = await all<{ line_name: string; station_name: string; order_idx: number }>("line_stations", "line_name, station_name, order_idx");
  const lineOrder: Record<string, string[]> = {};
  for (const r of [...ls].sort((a, b) => a.order_idx - b.order_idx)) (lineOrder[r.line_name] ??= []).push(r.station_name);
  const idx = { ...buildStationTokenIndex(sim), lineOrder };
  const pcs = await all<{ id: string; desired_area: string | null; other_requests: string | null }>("property_customers", "id, desired_area, other_requests");
  const BEFORE = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "off" }, AFTER = { DESIRED_AREA_STATIONS_STORE: "on", AREA_TOWN_STATIONS: "on" };
  const kinds: Record<string, number> = {}; let changed = 0, dropped = 0, notIdem = 0, townRows = 0, townKept = 0;
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue;
    const b = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: raw }, { other_requests: p.other_requests }, idx, BEFORE);
    const a = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: raw }, { other_requests: p.other_requests }, idx, AFTER);
    const k = a.kind ?? "same"; kinds[k] = (kinds[k] ?? 0) + 1;
    const town = replaceTownWordsWithStations(raw);
    if (town) townRows++;
    const show = process.argv.includes("--all") || b.to !== a.to || b.kind !== a.kind;
    if (b.to !== a.to || b.kind !== a.kind) changed++;
    // 黙って落ちる駅: 町の語の駅が「出した駅」にも「読めなかった駅」にも無い
    let drop: string[] = [];
    if (town && a.kind !== "town_pending" && a.to && a.to !== raw) {
      const outs = new Set([...a.to.split("・"), ...a.unread]);
      for (const w of town.words) for (const s of townWordStations(w) ?? []) if (!outs.has(s) && !(s === "なんば" && outs.has("難波")) && !(s === "難波" && outs.has("なんば"))) drop.push(`${w}→${s}`);
    } else if (town) townKept++;
    if (drop.length) dropped++;
    if (a.changed && a.to && a.to !== raw) { const again = storeDesiredAreaStations<Record<string, unknown>>({ desired_area: a.to }, { other_requests: a.updates.other_requests }, idx, AFTER); if (again.changed) notIdem++; }
    if (show) console.log(`${p.id.slice(0, 8)}「${raw.slice(0, 60)}」\n   前: ${b.kind ?? "-"} ${b.to ?? ""}\n   後: ${a.kind ?? "-"} ${a.to ?? ""}${a.unread.length ? ` 読めず:${a.unread.join("・")}` : ""}${drop.length ? `  ★落ち:${drop.join(",")}` : ""}`);
  }
  console.log(`\n件数 ${pcs.filter((p) => p.desired_area?.trim()).length}・後の種類 ${JSON.stringify(kinds)}・前と後で変わる ${changed}・町の語のある行 ${townRows}（書き換えない ${townKept}）・黙って落ちる駅のある行 ${dropped}・二度処理で変わる ${notIdem}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
