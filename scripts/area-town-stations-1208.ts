// scripts/area-town-stations-1208.ts — 町の語→近くの駅の表の裏付けを出す（読むだけ・作業員D・2026-12-08）
//
// 竹内さん（12/08 午後）: 町の語（堀江・新町・島之内…）と「〇〇周辺」は所在地ではなく近くの駅で探す。駅の選び方は推測で書かず、次の3つで裏付ける:
//   ① 実際の物件: property_pickups の資料（pdf_text）の所在地に「区＋町名」がある物件の最寄り駅（location.stations・徒歩10分以内）
//   ② 実際の検索: その語を desired_area に持つお客様の search_audits で押した駅（intended.station_names）
//   ③ 地図の近さ: 駅の座標（osaka-geo）で、①の物件が一番多い駅（錨）から 1.5km 以内
// 選ぶ線: ①で2件以上・最短徒歩7分以内・③の内の駅を件数の多い順に最大5駅。2駅に届かない時は①の1件以上・徒歩10分以内・③の内も足す。
//   （最初は徒歩5分の駅の真ん中からの距離にしたが、物件の偏りで真ん中がずれ 新町の阿波座（11件）が落ちたので、錨からの距離にした）
// 結果は人が読んで app/lib/area-town-words.ts の AREA_TOWN_STATIONS に写す（静的なのでコードに置く）。DB には書かない。
// 使い方: npx tsx --env-file=.env.local scripts/area-town-stations-1208.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { stationPoint, distanceKm, normStation, type LatLon } from "../app/lib/osaka-geo";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY が無い"); process.exit(1); }
const db = createClient(url, key) as SupabaseClient;

const TOWNS: Array<{ word: string; pats: string[] }> = [
  { word: "北堀江", pats: ["西区北堀江"] }, { word: "南堀江", pats: ["西区南堀江"] }, { word: "堀江", pats: ["西区北堀江", "西区南堀江"] },
  { word: "新町", pats: ["西区新町"] }, { word: "江戸堀", pats: ["西区江戸堀"] },
  { word: "島之内", pats: ["中央区島之内"] }, { word: "南船場", pats: ["中央区南船場"] }, { word: "東高麗橋", pats: ["中央区東高麗橋"] },
  { word: "本庄西", pats: ["北区本庄西"] }, { word: "喜連西", pats: ["平野区喜連西"] }, { word: "池田市渋谷", pats: ["池田市渋谷"] },
];

// 12/08 夜（統括役の頼み・瓦屋町）: --word=瓦屋町 --pat=中央区瓦屋町 で1語だけ（表に足す前の案・人が読んで決める）
const cliArg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=").slice(1).join("=");
const ONE = cliArg("word") ? [{ word: cliArg("word")!, pats: (cliArg("pat") ?? cliArg("word")!).split(",") }] : null;

async function main() {
  for (const t of ONE ?? TOWNS) {
    const props = new Map<string, Array<{ station: string; walk: number | null }>>();
    for (const pat of t.pats) {
      const { data, error } = await db.from("property_pickups").select("property_name, location").ilike("pdf_text", `%${pat}%`).not("location", "is", null).limit(500);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) props.set(String(r.property_name), ((r.location as any)?.stations ?? []).map((s: any) => ({ station: normStation(String(s.station)), walk: s.walk == null ? null : Number(s.walk) })));
    }
    const cnt = new Map<string, { n: number; minWalk: number }>();
    for (const st of props.values()) for (const s of st) if (s.walk != null && s.walk <= 10) { const c = cnt.get(s.station) ?? { n: 0, minWalk: 99 }; c.n++; c.minWalk = Math.min(c.minWalk, s.walk); cnt.set(s.station, c); }
    const all = [...cnt.entries()].map(([st, c]) => ({ s: st, ...c })).sort((x, y) => y.n - x.n || x.minWalk - y.minWalk);
    const anchorP = all.length ? stationPoint(all[0].s) : null;
    const rows = all.map((r) => { const p = stationPoint(r.s); return { ...r, km: anchorP && p ? Math.round(distanceKm(anchorP, p) * 100) / 100 : null }; });
    const center: LatLon | null = anchorP;
    let pick = rows.filter((r) => r.n >= 2 && r.minWalk <= 7 && r.km != null && r.km <= 1.5).slice(0, 5);
    if (pick.length < 2) pick = [...pick, ...rows.filter((r) => !pick.includes(r) && r.minWalk <= 10 && r.km != null && r.km <= 1.5)].slice(0, 5);
    // ② 実際の検索
    const { data: cs } = await db.from("property_customers").select("id").ilike("desired_area", `%${t.word}%`);
    const ids = (cs ?? []).map((c: any) => String(c.id));
    const pressed = new Map<string, number>();
    if (ids.length) {
      const { data: sa } = await db.from("search_audits").select("intended").in("property_customer_id", ids).limit(500);
      for (const a of sa ?? []) for (const s of ((a as any).intended?.station_names ?? []) as string[]) pressed.set(s, (pressed.get(s) ?? 0) + 1);
    }
    console.log(`\n■ ${t.word}（物件 ${props.size}件・お客様 ${ids.length}人・中心 ${center ? `${center.lat.toFixed(3)},${center.lon.toFixed(3)}` : "なし"}）`);
    console.log(`  選ぶ: ${pick.map((r) => `${r.s}（物件${r.n}件・最短徒歩${r.minWalk}分・${r.km}km）`).join("、") || "なし（裏付けが足りない）"}`);
    console.log(`  外した近い順: ${rows.filter((r) => !pick.includes(r)).slice(0, 6).map((r) => `${r.s}(${r.n}件/${r.minWalk}分/${r.km ?? "?"}km)`).join("、")}`);
    console.log(`  実際の検索で押した駅: ${[...pressed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([s, n]) => `${s}×${n}`).join("、") || "なし"}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
