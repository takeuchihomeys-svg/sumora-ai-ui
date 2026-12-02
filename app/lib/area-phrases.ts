// app/lib/area-phrases.ts — エリアの言い方を検索の駅・区に直す（純関数・DB 依存なし）
//
// 2026-12-02 作業員D（竹内さんの決め 12/02 昼・memory fact_owner_decisions_1202_night.md の29・30・統括役の頼み）:
//   ④ （間取りの「最大で1LDK」は condition-tiers.readFloorPlan）
//   ⑤ 「ミナミ」はなんば・心斎橋の両方を起点にする
//   ⑥ 「自転車で15分」は約3km（1分 0.2km）
//   ⑦ 「車で30〜40分圏内」は区・市の一覧（区役所・市役所の座標 WARD_COORDS から、1分 0.4km の距離の内）
//   ①「〇〇まで電車1本」③「〇〇線沿い」⑧「〇〇から3駅以内」は L2 の station-direct（stationsDirectTo の選び肢）で受ける＝ここでは扱わない。
//   「行きやすい」（電車15分・乗り換えなし）は area-want の area_plan のまま。
//
// ■ 決まり
//   - 起点の駅が読めない言い方は何も足さない（推測しない）。読めた言い方ごとに why（どの言い方から何を足したか）を残す。
//   - 自転車・車の分は範囲の上の方（「30〜40分」は40分）。
import { stationPoint, distanceKm, normStation, STATION_LINES, WARD_COORDS, type LatLon } from "./osaka-geo";

export const BIKE_KM_PER_MIN = 0.2; // ⑥ 15分≈3km
export const CAR_KM_PER_MIN = 0.4;  // ⑦ area-want の radiusAfter と同じ
/** ⑤ 地名 → 起点の駅 */
export const PLACE_BASES: ReadonlyArray<{ re: RegExp; name: string; bases: string[] }> = [
  { re: /ミナミ/, name: "ミナミ", bases: ["なんば", "心斎橋"] },
  { re: /キタ(?!ノ)/, name: "キタ", bases: ["梅田"] }, // 2026-12-02 竹内さん: キタ＝梅田のまとまり（L2 の PLACE_ANCHORS と同じ）
];

export type AreaPhraseHit = { kind: "near" | "bike" | "car" | "place"; phrase: string; base: string[]; stations: string[]; wards: string[]; why: string };

const nf = (s: string) => String(s ?? "").normalize("NFKC");
const knownStation = (w: string) => { const s = normStation(w.replace(/駅$/, "")); return STATION_LINES.has(s) ? s : null; };

/** 起点（駅か地名）を言い方の前の語から読む */
function basesOf(word: string): string[] {
  for (const p of PLACE_BASES) if (p.re.test(word)) return p.bases.filter((b) => STATION_LINES.has(normStation(b))).map(normStation);
  const s = knownStation(word);
  return s ? [s] : [];
}

/** 起点から半径 km の内の駅 */
export function stationsWithinKm(bases: ReadonlyArray<string>, km: number): string[] {
  const pts = bases.map((b) => stationPoint(b)).filter((p): p is LatLon => !!p);
  if (!pts.length) return [];
  const out: string[] = [];
  for (const st of STATION_LINES.keys()) {
    const p = stationPoint(st);
    if (p && pts.some((q) => distanceKm(p, q) <= km) && !out.includes(st)) out.push(st);
  }
  return out;
}
/** 起点から半径 km の内に中心がある区・市 */
export function wardsWithinKm(bases: ReadonlyArray<string>, km: number): string[] {
  const pts = bases.map((b) => stationPoint(b)).filter((p): p is LatLon => !!p);
  if (!pts.length) return [];
  const out: string[] = [];
  for (const [w, p] of WARD_COORDS) if (pts.some((q) => distanceKm(p, q) <= km)) out.push(w);
  return out;
}

const WORD = "([^\\s、,・/／()（）]{1,12}?)";
/** エリアの文の言い方を読む */
export function readAreaPhrases(text: string | null | undefined): AreaPhraseHit[] {
  const raw = nf(String(text ?? ""));
  const hits: AreaPhraseHit[] = [];
  // ⑥⑦ 「X(駅)から自転車で15分」「X(駅)から車で30〜40分圏内」
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*(?:から|まで)\\s*(自転車|チャリ|車|タクシー)\\s*で?\\s*(\\d{1,2})\\s*(?:分)?\\s*(?:[〜~～-]\\s*(\\d{1,2}))?\\s*分`, "g"))) {
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    const mins = Number(m[4] ?? m[3]);
    if (/自転車|チャリ/.test(m[2])) {
      const km = +(mins * BIKE_KM_PER_MIN).toFixed(1);
      hits.push({ kind: "bike", phrase: m[0], base: bases, stations: stationsWithinKm(bases, km), wards: [], why: `${m[1]}から自転車で${mins}分＝約${km}km（1分0.2km）の内の駅` });
    } else {
      const km = +(mins * CAR_KM_PER_MIN).toFixed(1);
      hits.push({ kind: "car", phrase: m[0], base: bases, stations: [], wards: wardsWithinKm(bases, km), why: `${m[1]}から車で${mins}分＝約${km}km（1分0.4km）の内に中心がある区・市` });
    }
  }
  return hits;
}
