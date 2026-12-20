// scripts/station-map-seed-drift-1208.ts — コードの駅→路線の表（seed-maps）と DB の station_map が食い違う駅を並べる（読むだけ・作業員D・2026-12-08）
//
// 駅ごとに コード（seed-maps の STATION_LINE_MAP）／DB（station_map）／line_stations（路線の並み）／拡張の実際の検索（search_audits のリアプロ・
// 直近90日・intended.station_names にその駅がある回で選んだ路線を route_ids から読む）を並べる。どちらが正かの案は人が読んで決める。DB には書かない。
// 使い方: npx tsx --env-file=.env.local scripts/station-map-seed-drift-1208.ts [--out=<json>]
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readFileSync, writeFileSync } from "fs";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;

async function all<T>(q: () => any): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break;
  }
  return rows;
}

async function main() {
  const js = readFileSync("app/api/seed-maps/route.ts", "utf8");
  const block = (name: string) => { const i = js.indexOf(`const ${name}`); return js.slice(i, js.indexOf("\n};", i)); };
  const code = new Map<string, string[]>();
  for (const m of block("STATION_LINE_MAP").matchAll(/"([^"]+)":\s*\[([^\]]*)\]/g)) code.set(m[1], [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  // リアプロの路線コード→路線名（拡張の表・読むだけ）
  const pm = readFileSync("chrome-extension/popup-maps.js", "utf8");
  const routeName = new Map<string, string>();
  for (const m of pm.matchAll(/"([^"]+)":"(\d{4})"/g)) routeName.set(m[2], m[1]);
  const sm = await all<{ token: string; confidence: number | null; source: string | null; realpro_lines: unknown; itandi_lines: unknown; reins_line: string | null; ward: string | null }>(() => db.from("station_map").select("token, confidence, source, realpro_lines, itandi_lines, reins_line, ward"));
  const ls = await all<{ line_name: string; station_name: string }>(() => db.from("line_stations").select("line_name, station_name"));
  const since = new Date(Date.now() - 90 * 86400_000).toISOString();
  const sa = await all<{ id: number; intended: { station_names?: string[]; route_ids?: string[] } | null }>(() => db.from("search_audits").select("id, intended").eq("site", "realpro").gte("created_at", since));
  const byTok = new Map(sm.map((r) => [r.token, r]));
  const rows: unknown[] = [];
  for (const [tok, lines] of code) {
    const r = byTok.get(tok);
    const dbLines = Array.isArray(r?.realpro_lines) ? (r!.realpro_lines as string[]) : [];
    if (r && JSON.stringify(dbLines) === JSON.stringify(lines)) continue;
    const lsLines = [...new Set(ls.filter((x) => x.station_name === tok).map((x) => x.line_name))];
    const cand = new Set([...lines, ...dbLines]);
    const hits = sa.filter((a) => (a.intended?.station_names ?? []).includes(tok));
    const chosen = new Map<string, number>();
    for (const a of hits) for (const id of a.intended?.route_ids ?? []) { const n = routeName.get(String(id)); if (n && cand.has(n)) chosen.set(n, (chosen.get(n) ?? 0) + 1); }
    rows.push({ token: tok, code: lines, db: r ? { lines: dbLines, itandi: r.itandi_lines, reins: r.reins_line, conf: r.confidence, source: r.source, ward: r.ward } : null, line_stations: lsLines, audits: { n: hits.length, ids: hits.slice(-3).map((a) => a.id), lines: Object.fromEntries(chosen) } });
  }
  console.log(`コードの駅 ${code.size}・食い違い ${rows.length}・search_audits（リアプロ90日）${sa.length}回`);
  for (const x of rows as any[]) console.log(`${x.token}\tコード:${x.code.join("・")}\tDB:${x.db ? `${x.db.lines.join("・") || "空"}(${x.db.conf}/${x.db.source})` : "行なし"}\tline_stations:${x.line_stations.join("・") || "なし"}\t検索:${x.audits.n}回 ${JSON.stringify(x.audits.lines)}`);
  if (out) writeFileSync(out, JSON.stringify(rows, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });

