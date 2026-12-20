// app/lib/station-token-index.ts — 駅名 → 物件検索の駅の表（station_map）の token（純関数・2026-12-08 作業員D・竹内さんの依頼 12/08「物件検索のデータベースと連携」）
//
// 拡張は station_map の token と完全一致で駅を押す。desired_area に書く駅名はここで必ず token にそろえる（寄せ方はこの1か所）。
// 決まり:
//   - 確かな行だけ使う: confidence ≥ STATION_TOKEN_MIN_CONFIDENCE（90）かつ realpro_lines が1つ以上（推測で入った行・言い方の行は使わない）
//   - 鍵は osaka-geo の正式な駅名（normStation＝別名・会社名の前置き・末尾の駅・ヶ／ケ・旧字・カタカナ⇔ひらがなを寄せる）
//   - 同じ鍵に行が2つ以上ある時: confidence の高い行 → 会社の前置きの無い token → 人が確かめた行（hardcoded・source に「:」の印）→ token が正式名と同じ → 字の短い順（例 なんば(80)／難波(100) → 難波・JR難波／難波 → 難波）
//   - 表に完全一致の token があれば、鍵より先にそれを使う（確かな行の時だけ）
import { normStation, PREFIXES } from "./osaka-geo";

/** 会社の前置き（osaka-geo の PREFIXES・「JR難波」「阪神尼崎」） */
const PREFIX_RE = new RegExp(`^(${PREFIXES.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`);

export const STATION_TOKEN_MIN_CONFIDENCE = 90;
export type StationMapRow = { token: string; confidence: number | null; source: string | null; realpro_lines?: unknown };
/** lineOrder: 路線（リアプロの内部名）→ 駅の並び（line_stations・沿線区間を駅に直す時だけ使う・無ければ区間は読まない） */
/** linesOf: token → realpro_lines（確かな行の・隣の駅を同じ路線で確かめる時だけ使う） */
export type StationTokenIndex = { size: number; exact: Set<string>; byKey: Map<string, string>; lineOrder?: Record<string, string[]>; linesOf?: Map<string, string[]> };

const linesArr = (v: unknown): string[] => {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return v.trim() ? [v.trim()] : []; } }
  return [];
};
const hasLines = (v: unknown) => {
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "string") { try { const a = JSON.parse(v); return Array.isArray(a) && a.length > 0; } catch { return v.trim().length > 0; } }
  return false;
};
export const isSureStationRow = (r: StationMapRow) => Number(r.confidence ?? 0) >= STATION_TOKEN_MIN_CONFIDENCE && hasLines(r.realpro_lines) && !!String(r.token ?? "").trim();

export function buildStationTokenIndex(rows: readonly StationMapRow[]): StationTokenIndex {
  const sure = rows.filter(isSureStationRow);
  const exact = new Set(sure.map((r) => r.token.trim()));
  const best = new Map<string, StationMapRow>();
  const better = (a: StationMapRow, b: StationMapRow, key: string) => {
    const ca = Number(a.confidence ?? 0), cb = Number(b.confidence ?? 0);
    if (ca !== cb) return ca > cb;
    // 2026-12-08 午後 作業員D: 会社の前置きの付いた token（JR難波）は前置きの無い token（難波）に負ける。
    //   前は「hardcoded を採る」だけで、難波の行に印（drift_hold:1208）が付いた途端に「なんば」が JR難波 に寄った（本番の station_map で見つけた）
    const pa = PREFIX_RE.test(a.token), pb = PREFIX_RE.test(b.token);
    if (pa !== pb) return !pa;
    // 人が確かめた行（hardcoded と、印のある行＝source に「:」）を採る
    const ha = a.source === "hardcoded" || String(a.source ?? "").includes(":"), hb = b.source === "hardcoded" || String(b.source ?? "").includes(":");
    if (ha !== hb) return ha;
    const ea = a.token === key, eb = b.token === key;
    if (ea !== eb) return ea;
    return a.token.length < b.token.length;
  };
  for (const r of sure) {
    const key = normStation(r.token.trim()) || r.token.trim();
    const cur = best.get(key);
    if (!cur || better(r, cur, key)) best.set(key, r);
  }
  const linesOf = new Map<string, string[]>();
  for (const r of sure) linesOf.set(r.token.trim(), [...new Set([...(linesOf.get(r.token.trim()) ?? []), ...linesArr(r.realpro_lines)])]);
  return { size: exact.size, exact, byKey: new Map([...best].map(([k, r]) => [k, r.token.trim()])), linesOf };
}

/** 駅名 → token（表に無い・確かでない時は null） */
export function stationTokenOf(name: string | null | undefined, idx: StationTokenIndex): string | null {
  const n = String(name ?? "").trim().replace(/駅$/, "");
  if (!n) return null;
  if (idx.exact.has(n)) return n;
  const key = normStation(n) || n;
  return idx.byKey.get(key) ?? null;
}

/** 同じ鍵に寄せた行の一覧（報告用: どちらに寄せたか） */
export function stationTokenMerges(rows: readonly StationMapRow[]): Array<{ key: string; chosen: string; others: string[] }> {
  const idx = buildStationTokenIndex(rows);
  const groups = new Map<string, string[]>();
  for (const r of rows) { if (!String(r.token ?? "").trim()) continue; const k = normStation(r.token.trim()) || r.token.trim(); groups.set(k, [...(groups.get(k) ?? []), r.token.trim()]); }
  return [...groups].filter(([, ts]) => new Set(ts).size > 1).map(([key, ts]) => ({ key, chosen: idx.byKey.get(key) ?? "（確かな行なし）", others: [...new Set(ts)].filter((t) => t !== idx.byKey.get(key)) }));
}
