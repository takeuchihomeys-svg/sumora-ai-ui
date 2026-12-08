// scripts/station-map-unread-candidates-1208.ts — 読めなかった駅の台帳（#994）の候補を集めて確かめる（読むだけ・作業員D・2026-12-08）
//
// property_customers の desired_area を全部読み、①area-want が駅と読んだのに駅の表（確かな行）に当たらない名前 ②area-want が読めなかった語
// ③desired-area-stations の「読めなかった駅」を集め、station_map（確かさ・路線）と line_stations（路線の並び）で確かめた状態を出す。DB には書かない。
// --plan=<json>: 足す案（前後の一覧）を書く。確かめた物だけ＝コードの駅→路線の表（seed-maps・拡張と同じ）にあり、DB の行は路線が空か無い駅。
//   itandi・REINS は station-line-maps の名前。推測で足さない・行は消さない・source に印（seed_maps:1208）。DB には書かない（当てるのは統括役の OK の後）
// 使い方: npx tsx --env-file=.env.local scripts/station-map-unread-candidates-1208.ts [--out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "fs";
import { parseAreaWant } from "../app/lib/area-want";
import { desiredAreaStationsOf } from "../app/lib/desired-area-stations";
import { loadStationTokenIndex } from "../app/lib/desired-area-stations-server";
import { stationTokenOf, buildStationTokenIndex } from "../app/lib/station-token-index";
import { normStation } from "../app/lib/osaka-geo";
import { ITANDI_LINE_MAP, REINS_LINE_MAP } from "../app/lib/station-line-maps";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;

async function all<T>(table: string, cols: string): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(cols).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break;
  }
  return rows;
}

async function main() {
  const idx = await loadStationTokenIndex(db); if (!idx) throw new Error("station_map を読めない");
  const pcs = await all<{ id: string; desired_area: string | null }>("property_customers", "id, desired_area");
  const sm = await all<{ token: string; confidence: number | null; source: string | null; realpro_lines: unknown; itandi_lines: unknown; reins_line: string | null; ward: string | null }>("station_map", "token, confidence, source, realpro_lines, itandi_lines, reins_line, ward");
  const ls = await all<{ line_name: string; station_name: string }>("line_stations", "line_name, station_name");
  const cand = new Map<string, { kind: Set<string>; ids: Set<string>; raws: Set<string> }>();
  const add = (w: string, kind: string, id: string, raw: string) => { const c = cand.get(w) ?? { kind: new Set(), ids: new Set(), raws: new Set() }; c.kind.add(kind); c.ids.add(id.slice(0, 8)); if (c.raws.size < 3) c.raws.add(raw.slice(0, 60)); cand.set(w, c); };
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue;
    const w = parseAreaWant(raw);
    for (const s of w.stations) if (!stationTokenOf(s.station, idx)) add(s.station, "area-want の駅が表に当たらない", p.id, raw);
    for (const u of w.unread) add(u, "area-want が読めない語", p.id, raw);
    const r = desiredAreaStationsOf(raw, idx, { DESIRED_AREA_STATIONS_STORE: "on" });
    for (const u of r?.unread ?? []) add(u, "読めなかった駅", p.id, raw);
  }
  const res = [...cand.entries()].map(([word, c]) => {
    const bare = word.replace(/駅$/, ""), key = normStation(bare);
    const rows = sm.filter((r) => r.token === bare || normStation(r.token) === key);
    const lines = [...new Set(ls.filter((r) => r.station_name === bare || normStation(r.station_name) === key).map((r) => r.line_name))];
    return { word, n: c.ids.size, kinds: [...c.kind], ids: [...c.ids].slice(0, 3), raws: [...c.raws], station_map: rows.map((r) => ({ token: r.token, conf: r.confidence, source: r.source, realpro: r.realpro_lines, itandi: r.itandi_lines, reins: r.reins_line, ward: r.ward })), line_stations: lines };
  }).sort((a, b) => b.n - a.n);
  console.log(`desired_area ${pcs.filter((p) => p.desired_area?.trim()).length}件・候補 ${res.length}語（駅の表 ${idx.size} token）`);
  for (const r of res) console.log(`${r.n}人\t${r.word}\t[${r.kinds.join("／")}]\tsm:${r.station_map.map((s) => `${s.token}(${s.conf}/${s.source ?? "-"}/rp${JSON.stringify(s.realpro)})`).join(",") || "なし"}\tls:${r.line_stations.join(",") || "なし"}\t例:${r.ids.join(",")}「${r.raws[0]}」`);
  if (out) writeFileSync(out, JSON.stringify(res, null, 1));
  const planOut = process.argv.find((a) => a.startsWith("--plan="))?.slice(7);
  if (!planOut) return;
  // 確かめの元: コードの駅→路線の表（app/api/seed-maps の STATION_LINE_MAP・拡張の popup-maps と同じ中身）と、itandi・REINS の名前の表（app/lib/station-line-maps）。
  //   seed-maps が入れるはずの値なのに、DB の行は路線が空（deepseek_nearby・unknown の 80）か行が無い駅だけを足す＝seed-maps を回し直した時と同じ値。
  //   seed-maps は全部を上書きする（12/08 の印・確かさの直しを戻す・難波 等の重なった名前を壊す）ので回さず、この駅だけ当てる
  const js = readFileSync("app/api/seed-maps/route.ts", "utf8");
  const block = (name: string) => { const i = js.indexOf(`const ${name}`); return js.slice(i, js.indexOf("\n};", i)); };
  const slm = new Map<string, string[]>();
  for (const m of block("STATION_LINE_MAP").matchAll(/"([^"]+)":\s*\[([^\]]*)\]/g)) slm.set(m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  const wardOf = new Map<string, string>();
  for (const m of block("STATION_WARD_MAP").matchAll(/"([^"]+)":\s*"([^"]*)"/g)) wardOf.set(m[1], m[2]);
  const byTok = new Map(sm.map((r) => [r.token, r]));
  const sureKey = new Map<string, string>();
  for (const r of sm) if (Number(r.confidence ?? 0) >= 90 && Array.isArray(r.realpro_lines) && (r.realpro_lines as unknown[]).length) sureKey.set(normStation(r.token), r.token);
  const hits = new Map(res.map((r) => [r.word.replace(/駅$/, ""), r]));
  const plan: unknown[] = [], skipped: string[] = [];
  for (const [tok, lines] of slm) {
    const before = byTok.get(tok) ?? null;
    const empty = !before || !Array.isArray(before.realpro_lines) || !(before.realpro_lines as unknown[]).length;
    if (!empty) continue;
    if (!before && sureKey.has(normStation(tok)) && sureKey.get(normStation(tok)) !== tok) { skipped.push(`${tok}: 別名（${sureKey.get(normStation(tok))} と同じ鍵）・行を足さない`); continue; }
    if (/(市|区|町|村)$/.test(tok)) { skipped.push(`${tok}: 市・区と同じ字（所在地の語を駅に取り違える）・足さない`); continue; }
    // 「三宮」は normStation で神戸三宮に寄る＝JR 三ノ宮（行が空）を落として阪急・阪神だけになる。三ノ宮と一緒に決めるまで足さない
    if (tok === "神戸三宮") { skipped.push(`${tok}: 「三宮」が神戸三宮だけに寄り JR 三ノ宮を落とす・三ノ宮と一緒に決める`); continue; }
    if (!before && /(電|線)/.test(tok.replace(/駅$/, "")) ) { skipped.push(`${tok}: 会社・路線の付いた別名・行を足さない`); continue; }
    const itandi = lines.flatMap((l) => { const v = (ITANDI_LINE_MAP as Record<string, string | string[] | undefined>)[l]; return v ? (Array.isArray(v) ? v : [v]) : []; });
    const reins = (REINS_LINE_MAP as Record<string, string | undefined>)[lines[0]] ?? null;
    if (!itandi.length || !reins) { skipped.push(`${tok}: itandi・REINS の名前が表に無い（${lines.join("・")}）`); continue; }
    const keep = before && before.source === "hardcoded"; // 元が seed-maps の行（桜島）は確かさ・印を変えず路線だけ
    const after = { realpro_lines: lines, itandi_lines: itandi, reins_line: reins, confidence: keep ? before!.confidence : 90, source: keep ? before!.source : "seed_maps:1208", ward: before?.ward || wardOf.get(tok) || null };
    const h = hits.get(tok);
    plan.push({ token: tok, customers: h?.n ?? 0, ids: h?.ids ?? [], op: before ? "update" : "insert", before, after });
  }
  writeFileSync(planOut, JSON.stringify({ at: new Date().toISOString(), plan, skipped }, null, 1));
  console.log(`\n足す案 ${plan.length}駅（${planOut}）`);
  for (const x of plan as Array<{ token: string; op: string; after: { realpro_lines: string[] } }>) console.log(`  ${x.op}\t${x.token}\t${x.after.realpro_lines.join("・")}`);
  for (const s of skipped) console.log(`  見送り\t${s}`);
  // 当てた後の駅の表で全員の desired_area を読み直し、変わる人を前後で出す（DB には書かない）
  const upd = new Map((plan as Array<{ token: string; after: { realpro_lines: string[]; confidence: number; source: string } }>).map((x) => [x.token, x.after]));
  const rows2 = sm.map((r) => upd.has(r.token) ? { ...r, ...upd.get(r.token)! } : r);
  for (const [t, a] of upd) if (!sm.some((r) => r.token === t)) rows2.push({ token: t, ward: null, itandi_lines: [], reins_line: null, ...a });
  const idx2 = { ...buildStationTokenIndex(rows2), lineOrder: idx.lineOrder };
  let changed = 0;
  for (const p of pcs) {
    const raw = (p.desired_area ?? "").trim(); if (!raw) continue;
    const a = desiredAreaStationsOf(raw, idx, { DESIRED_AREA_STATIONS_STORE: "on" }), b = desiredAreaStationsOf(raw, idx2, { DESIRED_AREA_STATIONS_STORE: "on" });
    const sa = a ? `${a.area}${a.unread.length ? ` 読めず:${a.unread.join("・")}` : ""}` : "（変えない）", sb = b ? `${b.area}${b.unread.length ? ` 読めず:${b.unread.join("・")}` : ""}` : "（変えない）";
    if (sa !== sb) { changed++; console.log(`  ${p.id.slice(0, 8)}「${raw.slice(0, 50)}」\n    前: ${sa.slice(0, 120)}\n    後: ${sb.slice(0, 120)}`); }
  }
  console.log(`当てた後に desired_area の読みが変わる人: ${changed}`);
  console.log(`見送り ${skipped.length}語`);
}
main().catch((e) => { console.error(e); process.exit(1); });
