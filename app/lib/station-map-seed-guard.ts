// app/lib/station-map-seed-guard.ts — seed-maps の station_map の上書きから、手で直した行と路線を守る（純関数・作業員D・2026-12-08）
//
// 統括役の頼み（12/08）: seed-maps（/api/seed-maps）を流し直しても、12/08 の印・確かさの直しが戻らないように。既定で守る。
//   ① 印のある行（source に「:」が入る line_stations:1208・seed_maps:1208・drift_fix:1208・town:〇〇・typo:〇〇、と not_station）は書かない
//   ② コードの表が DB の行の路線を減らす時は書かない（難波・岸里・帝塚山 等の食い違いは人の決め待ち＝コードで黙って消さない）
//   ③ 書く行も、コードの値が空の欄（ward・reins_line・itandi_lines）は DB の値を残す（消さない）
//   路線が空の行（deepseek_nearby・unknown の 80 等）や、コードが路線を足すだけの行は、今までどおりコードの値で書く
// 止める: SEED_MAPS_KEEP_MARKS=off（全部コードの値で上書き＝前の動き）。段で読む・既定 all（安全側の守り・名簿 switch-stage）
import { stagedOn, STAGE_ALL } from "./switch-stage";
type Env = Record<string, string | undefined>;

export type SeedStationRow = { token: string; ward: string | null; realpro_lines: string[]; itandi_lines: string[]; reins_line: string | null; confidence: number; source: string };
export type ExistingStationRow = { token: string; ward?: string | null; realpro_lines?: unknown; itandi_lines?: unknown; reins_line?: string | null; source?: string | null };
export type SeedKept = { token: string; why: "mark" | "drops_lines"; source: string | null; db: string[]; code: string[] };

export const isMarkedStationSource = (source: string | null | undefined) => typeof source === "string" && (source.includes(":") || source === "not_station");
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function guardSeedStationRows(seed: readonly SeedStationRow[], existing: readonly ExistingStationRow[], env: Env = process.env): { rows: SeedStationRow[]; kept: SeedKept[] } {
  if (!stagedOn("SEED_MAPS_KEEP_MARKS", env, STAGE_ALL)) return { rows: [...seed], kept: [] };
  const ex = new Map(existing.map((r) => [r.token, r]));
  const rows: SeedStationRow[] = [], kept: SeedKept[] = [];
  for (const s of seed) {
    const e = ex.get(s.token);
    if (!e) { rows.push(s); continue; }
    const dbLines = arr(e.realpro_lines);
    if (isMarkedStationSource(e.source)) { kept.push({ token: s.token, why: "mark", source: e.source ?? null, db: dbLines, code: s.realpro_lines }); continue; }
    if (dbLines.some((l) => !s.realpro_lines.includes(l))) { kept.push({ token: s.token, why: "drops_lines", source: e.source ?? null, db: dbLines, code: s.realpro_lines }); continue; }
    const dbItandi = arr(e.itandi_lines);
    rows.push({
      ...s,
      ward: s.ward || e.ward || null,
      reins_line: s.reins_line || e.reins_line || null,
      itandi_lines: s.itandi_lines.length ? s.itandi_lines : dbItandi,
    });
  }
  return { rows, kept };
}
