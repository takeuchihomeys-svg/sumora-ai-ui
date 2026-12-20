// app/lib/area-phrases.ts — エリアの言い方を検索の駅・区に直す（純関数・DB 依存なし）
//
// 2026-12-02 作業員D（竹内さんの決め 12/02 昼・memory fact_owner_decisions_1202_night.md の29・30・統括役の頼み）:
//   ④ （間取りの「最大で1LDK」は condition-tiers.readFloorPlan）
//   ⑤ 「ミナミ」はなんば・心斎橋の両方を起点にする
//   ⑥ 「自転車で15分」は約3km（1分 0.2km）
//   ⑦ 「車で30〜40分圏内」は区・市の一覧（区役所・市役所の座標 WARD_COORDS から、1分 0.4km の距離の内）
//   ①「〇〇まで電車1本」②「周辺」③「〇〇線沿い」⑤「ミナミ・キタ」⑧「〇〇から3駅以内」は L2 の station-direct（1be37a854）の関数で駅にする。
//   「行きやすい」（電車15分・乗り換えなし）は area-want の area_plan のまま。
//
// ■ 決まり
//   - 起点の駅が読めない言い方は何も足さない（推測しない）。読めた言い方ごとに why（どの言い方から何を足したか）を残す。
//   - 自転車・車の分は範囲の上の方（「30〜40分」は40分）。
import { stationPoint, distanceKm, normStation, normWard, stationKeyOf, stationsOfWard, STATION_LINES, WARD_COORDS, type LatLon } from "./osaka-geo";
import { areaPlanMoreFormsOn } from "./osaka-area-profile";
import { stagedOnGlobal } from "./staged-global"; // 2026-12-11 作業員C（AREA_MODE_DIST）
import { areaModeDistMoreOn, MOTORBIKE_KM_PER_MIN, WALK_ZONE_MINUTES } from "./walk-zone"; // 2026-12-11 作業員C（AREA_MODE_DIST_MORE）
import { readMoreAreaPhrases, inOsaka, dropSplitNeighbors } from "./area-phrases-more";
import { stationsOneRide, stationsWithinStops, stationsAround, stationsOnLine, stationsDirectTo, wardHubStations, stationsWithinTransfers, stationsInsideLoop, stationsBetween, type AreaStation } from "./station-direct";
import { readAreaFromTo, areaRangeFromToOn } from "./area-range-from-to";

export const BIKE_KM_PER_MIN = 0.2; // ⑥ 15分≈3km
export const CAR_KM_PER_MIN = 0.4;  // ⑦ area-want の radiusAfter と同じ
/** ⑤ 地名 → 起点の駅 */
export const PLACE_BASES: ReadonlyArray<{ re: RegExp; name: string; bases: string[] }> = [
  { re: /ミナミ/, name: "ミナミ", bases: ["なんば", "心斎橋"] },
  { re: /キタ(?!ノ)/, name: "キタ", bases: ["梅田"] }, // 2026-12-02 竹内さん: キタ＝梅田のまとまり（L2 の PLACE_ANCHORS と同じ）
];

export type AreaPhraseHit = { kind: "near" | "bike" | "car" | "place" | "stops" | "one_ride" | "line" | "ride_minutes" | "ward_near" | "soft" | "transfer1" | "loop" | "between"; phrase: string; base: string[]; stations: string[]; wards: string[]; why: string };

const nf = (s: string) => String(s ?? "").normalize("NFKC");
/** 会社・線の前置き（「地下鉄天満橋駅」「阪急十三」）は起点の駅の名前から外す */
const OPERATOR_PREFIX_RE = /^(?:大阪メトロ|Osaka\s*Metro|メトロ|地下鉄|市営地下鉄|市営|JR|ＪＲ|阪急|阪神|京阪|南海|近鉄|泉北|北大阪急行|北急|モノレール|大阪モノレール)\s*(?:線)?\s*(?:の)?\s*/i;
/**
 * 2026-12-02 作業員D（統括役の頼み①・物差しの読み漏れ「忍ヶ丘」「地下鉄天満橋」）: 駅の名前の表記の揺れを寄せる候補（純関数）。
 *   ヶ／ケ・ヵ／カ・ノ／の・旧字（髙→高・﨑→崎・濵→浜・邊→辺・德→徳）・末尾の「駅」・前置きの会社名。駅の辞書（STATION_LINES）に当たった最初の物を使う
 */
export function stationNameVariants(word: string): string[] {
  const base = nf(word).trim().replace(/駅$/, "").replace(OPERATOR_PREFIX_RE, "").replace(/駅$/, "");
  const old: Record<string, string> = { 髙: "高", 﨑: "崎", 濵: "浜", 邊: "辺", 德: "徳", 檜: "桧" };
  const v0 = base.replace(/[髙﨑濵邊德檜]/g, (c) => old[c] ?? c);
  const out = new Set<string>([base, v0]);
  for (const v of [...out]) {
    out.add(v.replace(/ヶ/g, "ケ")); out.add(v.replace(/ケ/g, "ヶ"));
    out.add(v.replace(/ヵ/g, "カ"));
    out.add(v.replace(/ノ/g, "の")); out.add(v.replace(/の/g, "ノ"));
    out.add(v.replace(/之/g, "ノ")); // 「住之江駅」＝南海の住ノ江（holdout ch029）
  }
  return [...out].filter(Boolean);
}
/** 2026-12-02 夕: 表記の揺れの寄せは L2 の osaka-geo.stationKeyOf を正にする（読めない時だけ前置きの会社名を外した候補で引き直す） */
const knownStation = (w: string) => stationKeyOf(nf(w).replace(/駅$/, "")) ?? stationNameVariants(w).map((v) => stationKeyOf(v)).find((x): x is string => !!x) ?? null;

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
/** 言い方の直前に「・」「と」「や」で並べた駅（「難波駅・梅田駅まで」の「難波駅・」）。駅に当たる物だけ・当たらなければ空 */
export function listedBefore(raw: string, i: number): { bases: string[]; start: number } {
  const head = raw.slice(Math.max(0, i - 40), i);
  const m = head.match(/((?:[^\s、,・/／()（）とや]{1,12}?(?:駅)?\s*[・とや]\s*)+)$/);
  if (!m) return { bases: [], start: i };
  const words = m[1].split(/\s*[・とや]\s*/).map((w) => w.replace(/駅$/, "").trim()).filter(Boolean);
  const bases = words.flatMap((w) => basesOf(w));
  // 1つでも駅でない語が混ざれば並びとは見ない（「バス・トイレ別」等を拾わない）
  if (!bases.length || bases.length < words.length) return { bases: [], start: i };
  return { bases, start: i - m[1].length };
}
/** 2026-12-11 作業員C: 分が自転車より前・自転車が駅より前の語順の自転車（既定 on・竹内さんの決め 12/11・止める時だけ =off） */
export const areaBikeMinutesFirstOn = (env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean => {
  // 2026-12-11 作業員C（stage-coverage の決まり 11/27・統括役）: サーバーでは段の表でも読む（既定 all・夜の見張りが戻せる）。口が無い所は env の =off だけ
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "all" }) => boolean }).__switchStagedOn;
  return g ? g("AREA_BIKE_MINUTES_FIRST", env, { kind: "all" }) : (env.AREA_BIKE_MINUTES_FIRST ?? "").trim().toLowerCase() !== "off";
};
const BIKE_RANGE = `(?:約)?\\s*(\\d{1,2})\\s*(?:分)?\\s*(?:[〜~～-]\\s*(\\d{1,2}))?\\s*分\\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?`;
/**
 * 自転車の語順2つ（純関数）: ①「X駅まで N分(ぐらい)で自転車」 ②「自転車で X駅まで N分」。
 *   ① は分と自転車の間に「で・の・は」と空白だけ（間に別の句があれば読まない＝「梅田まで20分、自転車置き場あり」は拾わない）
 */
export function bikeMinutesOrderMatches(raw: string): Array<{ 0: string; index: number; word: string; mins: number }> {
  const out: Array<{ 0: string; index: number; word: string; mins: number }> = [];
  const re1 = new RegExp(`${WORD}(?:駅)?\\s*(?:まで|から|へ)\\s*[、,]?\\s*${BIKE_RANGE}\\s*(?:で|の|は)?\\s*(?:自転車|チャリ)`, "g");
  const re2 = new RegExp(`(?:自転車|チャリ)\\s*で?\\s*${WORD}(?:駅)?\\s*(?:まで|から|へ)\\s*[、,]?\\s*${BIKE_RANGE}`, "g");
  for (const m of raw.matchAll(re1)) out.push({ 0: m[0], index: m.index ?? 0, word: m[1], mins: Number(m[3] ?? m[2]) });
  for (const m of raw.matchAll(re2)) out.push({ 0: m[0], index: m.index ?? 0, word: m[1], mins: Number(m[3] ?? m[2]) });
  return out.filter((x) => x.mins > 0 && x.mins <= 60);
}
// ─── 2026-12-11 作業員C（竹内さん 12/11 昼「駅の部分の距離のところ電車と自転車とかの距離の部分の判断のところの強化 他のパターンがあれば他も」・KB P1）───
//   本番の条件（438人）の手段の型を洗い出し、今の読みで落ちていた型のうち、推測なしで読める3つだけを足す（既定 off・AREA_MODE_DIST）:
//   D「日本橋から電車30分以内」＝「から」＋電車（「まで」と同じく乗り換え無しで N 分の駅）／I「本町駅から3駅以内か3キロ以内」の「か3キロ」＝前の言い方の起点から N km の円／
//   J「長堀橋心斎橋周辺」「近鉄八尾や久宝寺付近」＝並べた駅の名を分けて、それぞれの周辺（前後1駅）。
//   手段の書いていない「Xから N分」・「、」で並べた起点・バス・バイク・手段の混ざり・「徒歩圏内」は竹内さんに聞く（推測で決めない＝ここでは読まない）
export const areaModeDistOn = (env?: Record<string, string | undefined>) => stagedOnGlobal("AREA_MODE_DIST", env);
/** 起点の語→駅（ミナミ・キタは起点の駅の両方）。読めなければ空（commute-mode-guard も同じ口で引く） */
export function areaBasesOf(word: string): string[] { return basesOf(word); }
/** J: 続けて書いた・「や」「と」で並べた駅の名を分ける（全部が駅に当たる時だけ・1つでも当たらなければ空）（純関数） */
export function splitListedStations(word: string): string[] {
  const parts = nf(word).split(/\s*(?:や|と|及び|および)\s*/).map((w) => w.replace(/駅$/, "").trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const one = knownStation(p);
    if (one) { out.push(one); continue; }
    // 続けて書いた名（「長堀橋心斎橋」）: 前から一番長く駅に当たる所で切る（2文字以上・残りも全部駅に当たる時だけ）
    let rest = p; const seg: string[] = [];
    while (rest) {
      let hit: string | null = null, len = 0;
      for (let k = Math.min(rest.length, 12); k >= 2; k--) { const s = knownStation(rest.slice(0, k).replace(/駅$/, "")); if (s) { hit = s; len = k; break; } }
      if (!hit) return [];
      seg.push(hit); rest = rest.slice(len).replace(/^駅/, "");
    }
    out.push(...seg);
  }
  return out.length >= 2 ? [...new Set(out)] : [];
}
function readModeDistMore(raw: string, hits: ReadonlyArray<AreaPhraseHit>, used: (i: number, len: number) => boolean): AreaPhraseHit[] {
  const out: AreaPhraseHit[] = [];
  const names = (xs: AreaStation[]) => [...new Set(xs.map((x) => x.station))];
  // D 「X(駅)から電車で N分」／Q1 手段なしの「X(駅)から N分」も「Xまで N分」と同じ電車の読み（2026-12-11 統括役「まで は読めて から は読めない食い違いを直す」・竹内さんの答えが別なら直す）
  //   自転車・車・徒歩・バスの語が入る言い方はここで取らない（上の自転車・車の網と徒歩の網が読む）
  for (const m of raw.matchAll(KARA_MIN_RE())) {
    const i = m.index ?? 0;
    if (used(i, m[0].length) || NEAR_MODE_WORD.test(m[0])) continue;
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    const n = Number(m[2]);
    // 同じ文に電車以外の手段の語があればその手段で読む（電車と書いた句は電車のまま）
    const md = TRAIN_WORD.test(m[0]) ? null : sentenceModeAt(raw, i, m[0].length);
    if (md) { const h = sentenceModeHit(md, bases, n, m[0]); if (h) out.push(h); continue; }
    const st = bases.flatMap((b) => names(stationsDirectTo({ station: b, mode: "direct", maxMinutes: n }, { maxMinutes: n })));
    out.push({ kind: "ride_minutes", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${bases.join("・")}から電車で${n}分＝乗り換え無しで${n}分の駅` });
  }
  // I 「…以内か3キロ以内」: 起点の書いていない km は、すぐ前（3字以内）で終わる言い方の起点から（「か・または・もしくは」で続く時だけ）
  for (const m of raw.matchAll(/(?:か|または|又は|もしくは)\s*(?:約|半径)?\s*(\d{1,2}(?:\.\d)?)\s*(?:km|キロ)\s*(?:圏内|以内|くらい|ぐらい|程度)?/gi)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const prev = [...hits, ...out].map((h) => ({ h, end: raw.indexOf(h.phrase) + h.phrase.length })).filter((x) => x.h.base.length && x.end > 0 && x.end <= i && i - x.end <= 3).sort((a, b) => b.end - a.end)[0];
    if (!prev) continue;
    const km = Number(m[1]);
    const st = stationsWithinKm(prev.h.base, km).filter(inOsaka);
    out.push({ kind: "near", phrase: m[0], base: prev.h.base, stations: [...new Set([...prev.h.base, ...st])], wards: [], why: `${prev.h.base.join("・")}から${km}kmの内の駅（前の言い方「${prev.h.phrase}」の起点）` });
  }
  // J 並べた駅の名の周辺（「長堀橋心斎橋周辺」「近鉄八尾や久宝寺付近」）
  //   2026-12-11 作業員C（本番の差の目読み fe0cc81a「本町通り北側（中之島の川まで）西は阿波座、東は天満橋…本町や淀屋橋周辺ベスト」）:
  //   境の言い方（北側・西は・川まで）で範囲を区切った文は、前後1駅に広げると境の外（心斎橋・梅田）が入るので J では広げない
  if (!/[東西南北]側|[東西南北]は|まで\s*[)）]/.test(raw)) for (const m of raw.matchAll(/([^\s、,・/／()（）]{3,24}?)\s*の?\s*(?:辺り|あたり|付近|周辺|近辺)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length) || [...hits, ...out].some((h) => h.phrase === m[0])) continue;
    const bases = splitListedStations(m[1]);
    if (!bases.length) continue;
    const st = bases.flatMap((b) => names(stationsAround(b)));
    out.push({ kind: "near", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${bases.join("・")}の周辺＝それぞれと前後1駅（並べた駅の名を分けた）` });
  }
  return out;
}
// 2026-12-11 作業員C（竹内さんの答え Q1 12/11「までは基本的に電車 文読めば徒歩か自転車の場合も判断できる」・統括役・AREA_MODE_DIST の中）:
//   手段の書いていない「Xまで／から N分」は電車。ただし同じ文（。！？・改行で区切る1まとまり）のどこかに徒歩・自転車・車・バイク・バスの語があれば、
//   語の並びに関わらずその手段で読む（「大阪駅まで20分ぐらい、自転車で」「梅田まで20分（徒歩）」）。電車の通勤としては数えない。
//   守り: 手段の語が別の意味で出る言い方（自転車置き場・駐輪場・駐車場・バス・トイレ別・駅徒歩10分以内・徒歩圏）と、
//   自分の分を持つ手段の句（「天満橋から自転車で10分」＝その句は上の網が読む）は手段の判断から外す。
export type SentenceMode = "bike" | "walk" | "car" | "bus" | "motorbike";
const MODE_NOISE = /自転車\s*置き?\s*場|駐輪場?|バイク\s*置き?\s*場|駐車場?|車庫|ユニットバス|バス\s*[・･/／と]?\s*トイレ|トイレ\s*[・･/／と]?\s*バス|バストイレ|バス付き?|バスタブ|駅\s*(?:から)?\s*徒歩|徒歩\s*圏|(?:徒歩|歩いて|自転車|チャリ|(?<!電)車|バイク|原付|バス|タクシー)\s*で?\s*(?:約)?\s*\d{1,2}\s*分/g;
const SENTENCE_END = /[。．！!？?\n]/;
/** 句（raw の i から len 字）の入った文の手段の語（純関数・句の中の字は見ない・別の意味の語は外す） */
export function sentenceModeAt(raw: string, i: number, len: number): SentenceMode | null {
  let s = i; while (s > 0 && !SENTENCE_END.test(raw[s - 1])) s--;
  let e = i + len; while (e < raw.length && !SENTENCE_END.test(raw[e])) e++;
  const rest = `${raw.slice(s, i)} ${raw.slice(i + len, e)}`.replace(MODE_NOISE, " ");
  if (/自転車|チャリ/.test(rest)) return "bike";
  if (/徒歩|歩いて|歩き|歩ける/.test(rest)) return "walk";
  if (/バイク|原付/.test(rest)) return "motorbike";
  if (/(?<![電駐列下乗発停降])車(?![庫両窓])|タクシー/.test(rest)) return "car";
  if (/バス/.test(rest)) return "bus";
  return null;
}
/** 文の手段で読んだ当たり（バス・バイクは速さが決まっていない＝竹内さんに聞く Q3 → 当たりを作らない・電車としても数えない） */
function sentenceModeHit(mode: SentenceMode, bases: string[], n: number, phrase: string): AreaPhraseHit | null {
  const b = bases.join("・");
  if (mode === "bike") { const km = +(n * BIKE_KM_PER_MIN).toFixed(1); return { kind: "bike", phrase, base: bases, stations: stationsWithinKm(bases, km), wards: [], why: `${b}まで${n}分（同じ文に自転車）＝自転車で約${km}km（1分0.2km）の内の駅` }; }
  if (mode === "walk") { const km = +(n * 0.08).toFixed(2); return { kind: "near", phrase, base: bases, stations: [...new Set([...bases, ...stationsWithinKm(bases, km).filter(inOsaka)])], wards: [], why: `${b}まで${n}分（同じ文に徒歩）＝徒歩で約${km}km（1分80m）の内の駅` }; }
  if (mode === "car") { const km = +(n * CAR_KM_PER_MIN).toFixed(1); return { kind: "car", phrase, base: bases, stations: [], wards: wardsWithinKm(bases, km), why: `${b}まで${n}分（同じ文に車）＝車で約${km}km（1分0.4km）の内に中心がある区・市` }; }
  // 2026-12-11 作業員C（竹内さん Q3・KB c60a1370・AREA_MODE_DIST_MORE 既定 off）: バイクは車より少し遅いくらい（1分0.35km）・バスは答えが無いので今のまま（当たりなし）
  if (mode === "motorbike" && areaModeDistMoreOn()) return motorbikeHit(bases, n, phrase, `${b}まで${n}分（同じ文にバイク）`);
  return null;
}
function motorbikeHit(bases: string[], n: number, phrase: string, head: string): AreaPhraseHit {
  const km = +(n * MOTORBIKE_KM_PER_MIN).toFixed(1);
  return { kind: "car", phrase, base: bases, stations: [], wards: wardsWithinKm(bases, km), why: `${head}＝バイクで約${km}km（1分${MOTORBIKE_KM_PER_MIN}km・車より少し遅い）の内に中心がある区・市` };
}
// ─── 2026-12-11 作業員C（竹内さんの答え 12/11 16時台・AREA_MODE_DIST_MORE 既定 off）───
//   Q3 混在（KB 490a34f7）「自転車か電車で20分」のように手段が2つ並んだ時は、両方の手段の範囲を足す（手段ごとに当たりを1つずつ）。
//   語順は ①「X(駅)まで 自転車か電車で N分」 ②「自転車か電車で X(駅)まで N分」。並びの言葉は か・or・または・もしくは・や・／。
const MIX_MODE = "(電車|地下鉄|JR|自転車|チャリ|徒歩|歩き|(?<!電)車|タクシー|バイク|原付)";
const MIX_CONN = "\\s*(?:か|or|OR|または|又は|もしくは|や|[/／])\\s*";
type MixMode = SentenceMode | "train";
function mixModeOf(w: string): MixMode {
  if (/電車|地下鉄|JR/.test(w)) return "train";
  if (/自転車|チャリ/.test(w)) return "bike";
  if (/徒歩|歩き/.test(w)) return "walk";
  if (/バイク|原付/.test(w)) return "motorbike";
  return "car";
}
/** 起点の語の後ろから駅に当たる所を探す（「大阪市内で梅田」→梅田）。読めなければ空 */
function basesOfTail(word: string): string[] {
  for (let k = 0; k < word.length - 1; k++) { const b = basesOf(word.slice(k)); if (b.length) return b; }
  return [];
}
export function readMixedModes(raw: string): AreaPhraseHit[] {
  const out: AreaPhraseHit[] = [];
  const SFX = "\\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?";
  const reA = new RegExp(`${WORD}(?:駅)?\\s*(?:まで|から|へ)\\s*[、,]?\\s*${MIX_MODE}${MIX_CONN}${MIX_MODE}\\s*(?:で|の)?\\s*(?:約)?\\s*(\\d{1,2})\\s*分${SFX}`, "g");
  const reB = new RegExp(`${MIX_MODE}${MIX_CONN}${MIX_MODE}\\s*(?:で|の)?\\s*${WORD}(?:駅)?\\s*(?:まで|から|へ)\\s*[、,]?\\s*(?:約)?\\s*(\\d{1,2})\\s*分${SFX}`, "g");
  const push = (word: string, a: string, b: string, n: number, phrase: string) => {
    const bases = basesOfTail(word);
    const ma = mixModeOf(a), mb = mixModeOf(b);
    if (!bases.length || !(n > 0 && n <= 90) || ma === mb) return;
    for (const md of [ma, mb]) {
      if (md === "train") {
        const st = bases.flatMap((x) => [...new Set(stationsDirectTo({ station: x, mode: "direct", maxMinutes: n }, { maxMinutes: n }).map((s) => s.station))]);
        out.push({ kind: "ride_minutes", phrase, base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${bases.join("・")}まで電車で${n}分（「${a}か${b}」の電車の分・竹内さん 12/11 両方の範囲を足す）` });
        continue;
      }
      const h = md === "motorbike" ? motorbikeHit(bases, n, phrase, `${bases.join("・")}までバイクで${n}分`) : sentenceModeHit(md, bases, n, phrase);
      if (h) out.push({ ...h, why: `${h.why}（「${a}か${b}」・竹内さん 12/11 両方の範囲を足す）` });
    }
  };
  for (const m of raw.matchAll(reA)) push(m[1], m[2], m[3], Number(m[4]), m[0]);
  for (const m of raw.matchAll(reB)) push(m[3], m[1], m[2], Number(m[4]), m[0]);
  // バイクが先の語順「バイクで X(駅)まで N分」（1つの手段・自転車の②と同じ形。起点の語に「バイクで」が入って読めなかった）
  const reC = new RegExp(`(?:バイク|原付)\\s*で\\s*${WORD}(?:駅)?\\s*(?:まで|から|へ)\\s*[、,]?\\s*(?:約)?\\s*(\\d{1,2})\\s*分${SFX}`, "g");
  for (const m of raw.matchAll(reC)) {
    const bases = basesOfTail(m[1]);
    const n = Number(m[2]);
    if (bases.length && n > 0 && n <= 90 && !out.some((h) => h.phrase.includes(m[0]) || m[0].includes(h.phrase))) out.push(motorbikeHit(bases, n, m[0], `バイクで${bases.join("・")}まで${n}分`));
  }
  return out;
}
/** Q4（KB 7fa55f8e）: 「X(駅)から徒歩圏内」「X駅徒歩圏」（分の数字なし）＝ X から徒歩20分（1分80m・駅近の10分とは別） */
export function readWalkZone(raw: string, used: (i: number, len: number) => boolean): AreaPhraseHit[] {
  const out: AreaPhraseHit[] = [];
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*(?:から|の|まで)?\\s*(?:の)?\\s*徒歩\\s*圏(?!\\s*内?\\s*(?:で|の)?\\s*\\d)\\s*(?:内)?`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOfTail(m[1]);
    if (!bases.length) continue;
    const km = +(WALK_ZONE_MINUTES * 0.08).toFixed(2);
    out.push({ kind: "near", phrase: m[0], base: bases, stations: [...new Set([...bases, ...stationsWithinKm(bases, km).filter(inOsaka)])], wards: [], why: `${bases.join("・")}から徒歩圏内＝徒歩${WALK_ZONE_MINUTES}分・約${km}km（1分80m）の内の駅（竹内さん 12/11・駅近の10分とは別）` });
  }
  return out;
}
const MADE_MIN_RE = () => new RegExp(`${WORD}(?:駅)?\\s*(?:まで|へ|に)\\s*[、,]?\\s*(?:電車|地下鉄|JR)?\\s*(?:で)?\\s*(?:の)?\\s*(?:アクセス|通勤|通学)?\\s*(?:約)?\\s*(\\d{1,2})\\s*分\\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?`, "g");
const KARA_MIN_RE = () => new RegExp(`${WORD}(?:駅)?\\s*から\\s*[、,]?\\s*(?:(?:電車|地下鉄|JR)\\s*(?:で)?)?\\s*(?:の)?\\s*(?:アクセス|通勤|通学)?\\s*(?:約)?\\s*(\\d{1,2})\\s*分\\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?`, "g");
const NEAR_MODE_WORD = /自転車|チャリ|(?<!電)車|タクシー|徒歩|歩いて|バス/;
const TRAIN_WORD = /電車|地下鉄|JR/;
/** 通勤の欄の出口が使う: 手段の書いていない「Xまで／から N分」のうち、同じ文に電車以外の手段がある句の起点（純関数・AREA_MODE_DIST の時だけ呼ばれる） */
export function sentenceModeBases(text: string | null | undefined): Array<{ bases: string[]; mode: SentenceMode }>;
export function sentenceModeBases(text: string | null | undefined, withTrain: true): Array<{ bases: string[]; mode: SentenceMode | "train" }>;
/** withTrain: 手段の無い句（電車と書いた句も）は train として返す（commute_mode の書き手が使う） */
export function sentenceModeBases(text: string | null | undefined, withTrain = false): Array<{ bases: string[]; mode: SentenceMode | "train" }> {
  const raw = nf(String(text ?? ""));
  const out: Array<{ bases: string[]; mode: SentenceMode | "train" }> = [];
  for (const re of [MADE_MIN_RE(), KARA_MIN_RE()]) for (const m of raw.matchAll(re)) {
    if (NEAR_MODE_WORD.test(m[0])) continue;
    const train = TRAIN_WORD.test(m[0]);
    if (train && !withTrain) continue;
    const mode = train ? null : sentenceModeAt(raw, m.index ?? 0, m[0].length);
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    if (mode) out.push({ bases, mode });
    else if (withTrain) out.push({ bases, mode: "train" });
  }
  return out;
}
/** エリアの文の言い方を読む */
export function readAreaPhrases(text: string | null | undefined): AreaPhraseHit[] {
  const raw = nf(String(text ?? ""));
  const hits: AreaPhraseHit[] = [];
  // 2026-12-11 作業員C（竹内さん Q3・AREA_MODE_DIST_MORE 既定 off）: 手段が2つ並んだ言い方を先に読む（両方の範囲）・下の網はその句を取らない。off は空＝今と同じ
  const more = areaModeDistMoreOn();
  if (more) hits.push(...readMixedModes(raw));
  const inMixed = (i: number, len: number) => hits.some((h) => { const j = raw.indexOf(h.phrase); return j >= 0 && i < j + h.phrase.length && i + len > j; });
  // ⑥⑦ 「X(駅)から自転車で15分」「X(駅)から車で30〜40分圏内」
  // 「なんば自転車で15分」（から無し・実物 cr019）・「忍ヶ丘駅周辺、車で30~40分圏内」（起点は前の節・実物 cr012）も読む
  //   2026-12-11 作業員C（Q3・AREA_MODE_DIST_MORE）: on の時はバイク・原付も（1分0.35km）
  for (const m of raw.matchAll(new RegExp(`(?:${WORD}(?:駅)?\\s*(?:から|まで)?\\s*)?(自転車|チャリ|(?<!電)車|タクシー${more ? "|バイク|原付" : ""})\\s*で?\\s*(\\d{1,2})\\s*(?:分)?\\s*(?:[〜~～-]\\s*(\\d{1,2}))?\\s*分`, "g"))) {
    if (more && inMixed(m.index ?? 0, m[0].length)) continue;
    let bases = m[1] ? basesOf(m[1]) : [];
    if (!bases.length) bases = baseBefore(raw, m.index ?? 0);
    if (!bases.length) continue;
    const mins = Number(m[4] ?? m[3]);
    if (/自転車|チャリ/.test(m[2])) {
      const km = +(mins * BIKE_KM_PER_MIN).toFixed(1);
      hits.push({ kind: "bike", phrase: m[0], base: bases, stations: stationsWithinKm(bases, km), wards: [], why: `${m[1]}から自転車で${mins}分＝約${km}km（1分0.2km）の内の駅` });
    } else if (/バイク|原付/.test(m[2])) {
      hits.push(motorbikeHit(bases, mins, m[0], `${m[1] ?? bases.join("・")}からバイクで${mins}分`));
    } else {
      const km = +(mins * CAR_KM_PER_MIN).toFixed(1);
      hits.push({ kind: "car", phrase: m[0], base: bases, stations: [], wards: wardsWithinKm(bases, km), why: `${m[1]}から車で${mins}分＝約${km}km（1分0.4km）の内に中心がある区・市` });
    }
  }
  const used = (i: number, len: number) => hits.some((h) => { const j = raw.indexOf(h.phrase); return j >= 0 && i < j + h.phrase.length && i + len > j; });
  // 2026-12-11 作業員C（竹内さん 12/11「〇〇駅まで N分ぐらいで自転車で行ける距離」は自転車の距離・KB P1・実物 38ca976f）:
  //   上の網は「X(駅)(から|まで) 自転車で N分」の語順だけ。分が自転車の前に来る「X駅まで N分ぐらいで自転車で行ける」・
  //   「自転車で X駅まで N分」は拾えず、下の電車の分（ride_minutes）が「X駅まで N分」を取って乗り換え無し N分の駅に広げていた。
  //   電車の網より先に、この2つの語順も自転車として読む（範囲は上と同じ 1分0.2km・分は範囲の上の方）。止める: AREA_BIKE_MINUTES_FIRST=off
  if (areaBikeMinutesFirstOn()) for (const m of bikeMinutesOrderMatches(raw)) {
    if (used(m.index, m[0].length)) continue;
    const bases = basesOf(m.word);
    if (!bases.length) continue;
    const km = +(m.mins * BIKE_KM_PER_MIN).toFixed(1);
    hits.push({ kind: "bike", phrase: m[0], base: bases, stations: stationsWithinKm(bases, km), wards: [], why: `${m.word}まで自転車で${m.mins}分＝約${km}km（1分0.2km）の内の駅` });
  }
  // 分の無い自転車（「寺田町辺りなので、自転車送迎可能な範囲」・実物 cr032 の⑧）＝15分（約3km）として、起点は前の節の駅
  for (const m of raw.matchAll(/(自転車|チャリ)\s*(?:で|の)?\s*(?:送迎|通える|通勤|通学|行ける|圏内|範囲|移動)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = baseBefore(raw, i);
    if (!bases.length) continue;
    const km = +(15 * BIKE_KM_PER_MIN).toFixed(1);
    hits.push({ kind: "bike", phrase: m[0], base: bases, stations: stationsWithinKm(bases, km), wards: [], why: `${bases.join("・")}から${m[0]}（分の指定なし＝15分・約${km}km として）` });
  }
  const names = (xs: AreaStation[]) => [...new Set(xs.map((x) => x.station))];
  // 「七道駅まで電車で15分程度」「地下鉄天満橋駅まで、アクセス20分圏内」＝その駅に乗り換え無しで N 分の駅（L2 station-direct.stationsDirectTo）
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*(?:まで|へ|に)\\s*[、,]?\\s*(?:電車|地下鉄|JR)?\\s*(?:で)?\\s*(?:の)?\\s*(?:アクセス|通勤|通学)?\\s*(?:約)?\\s*(\\d{1,2})\\s*分\\s*(?:程度|以内|圏内|くらい|ぐらい|ほど|位)?`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length) || /自転車|チャリ|(?<!電)車|タクシー|徒歩|歩いて|バス/.test(m[0])) continue;
    const own = basesOf(m[1]);
    if (!own.length) continue;
    // 「難波駅・梅田駅まで電車で30分以内」（YUMA の列・作業員L2 の見つけ 12/03）: 「・」「と」「や」で並べた前の駅も同じ起点（どちらにも N 分＝和集合）
    const prev = listedBefore(raw, i);
    const bases = [...new Set([...prev.bases, ...own])];
    const n = Number(m[2]);
    // 2026-12-11 作業員C（竹内さん Q1・AREA_MODE_DIST）: 同じ文に電車以外の手段の語があればその手段で読む（電車と書いた句は電車のまま・off は今と同じ）
    const md = areaModeDistOn() && !TRAIN_WORD.test(m[0]) ? sentenceModeAt(raw, i, m[0].length) : null;
    if (md) { const h = sentenceModeHit(md, bases, n, raw.slice(prev.start, i + m[0].length)); if (h) hits.push(h); continue; }
    const st = bases.flatMap((b) => names(stationsDirectTo({ station: b, mode: "direct", maxMinutes: n }, { maxMinutes: n })));
    hits.push({ kind: "ride_minutes", phrase: raw.slice(prev.start, i + m[0].length), base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${bases.join("・")}まで電車で${n}分＝乗り換え無しで${n}分の駅` });
  }
  // ⑧ 「X(駅)から3駅以内」＝乗り換え無しで前後 N 駅（L2 station-direct.stationsWithinStops）
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*から\\s*(\\d{1,2}|[一二三四五])\\s*駅\\s*(?:以内|圏内|くらい|ぐらい|程度)?`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    const n = Number(({ 一: "1", 二: "2", 三: "3", 四: "4", 五: "5" } as Record<string, string>)[m[2]] ?? m[2]);
    hits.push({ kind: "stops", phrase: m[0], base: bases, stations: [...bases, ...names(stationsWithinStops(placeOrStation(m[1], bases), n))], wards: [], why: `${m[1]}から${n}駅以内＝乗り換え無しで前後${n}駅（竹内さんの決め 12/02）` });
  }
  // ① 「X(駅)まで(電車)1本・乗り換えなし・直通」（分の指定なし）＝乗り換え無しなら時間は問わない（L2 station-direct.stationsOneRide）
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*(?:まで|へ|に)\\s*(?:電車|地下鉄|JR)?\\s*で?\\s*(?:[1１一]本|乗り?換え?(?:なし|無し|不要)|乗換(?:なし|無し)|直通)(?![^、,。]{0,8}\\d{1,2}\\s*分)`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    const st = bases.flatMap((b) => names(stationsOneRide(b)));
    hits.push({ kind: "one_ride", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${m[1]}まで電車1本＝乗り換え無しなら時間は問わない（竹内さんの決め 12/02・「行きやすい」の15分とは別）` });
  }
  // ③ 「〇〇線沿い・沿線」＝大阪府内のその線の全駅（L2 station-direct.stationsOnLine）
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,14}?線)\s*(?:の)?\s*(?:沿い|沿線)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const st = names(stationsOnLine(m[1], { prefs: ["大阪府"], contextText: raw }));
    if (!st.length) continue;
    hits.push({ kind: "line", phrase: m[0], base: [], stations: st, wards: [], why: `${m[1]}沿い＝大阪府内のその線の全駅（竹内さんの決め 12/02）` });
  }
  // ② 「X(駅)の?(辺り・周辺・付近)」＝X と前後1駅（ミナミ・キタは起点の駅の両方から・L2 station-direct.stationsAround）
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*の?\\s*(?:辺り|あたり|付近|周辺|近辺)`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    hits.push({ kind: "near", phrase: m[0], base: bases, stations: [...new Set([...bases, ...names(stationsAround(placeOrStation(m[1], bases)))])], wards: [], why: `${m[1]}の周辺＝${bases.join("・")}と前後1駅（竹内さんの決め 12/02）` });
  }
  // 「天王寺区又はその周辺」「北区周辺」＝区の代表駅（L2 station-direct.wardHubStations）を起点に、区の駅と代表駅の前後1駅
  for (const m of raw.matchAll(/((?:大阪市)?[^\s、,・/／()（）]{1,6}?区)\s*(?:又は|または|か)?\s*(?:その)?\s*(?:周辺|付近|辺り|あたり|近辺)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const ward = normWard(m[1]);
    const hubs = ward ? wardHubStations(ward, 1) : [];
    if (!ward || !hubs.length) continue;
    // ⑭（竹内さんの決め 12/02 夕）「〇〇区近辺」＝その区の中だけ（「周辺」の前後1駅とは別）
    if (/近辺/.test(m[0])) {
      hits.push({ kind: "ward_near", phrase: m[0], base: hubs, stations: stationsOfWard(ward), wards: [ward], why: `${m[1]}近辺＝その区の中だけ（竹内さんの決め 12/02）` });
      continue;
    }
    const st = [...new Set([...hubs, ...hubs.flatMap((h) => names(stationsAround(h)))])];
    hits.push({ kind: "ward_near", phrase: m[0], base: hubs, stations: st, wards: [ward], why: `${m[1]}の周辺＝区の代表駅（${hubs.join("・")}）を起点に、区と前後1駅` });
  }
  // 「梅田(大阪)へ通勤しやすい」「本町にアクセスしやすい」＝行きやすいと同じ（乗り換え無しの電車15分・竹内さんの決め 26）。area_plan が作られない時（線・区が並ぶ人）の受け口
  for (const m of raw.matchAll(new RegExp(`${WORD}(?:駅)?\\s*(?:[（(][^）)]{1,8}[）)])?\\s*(?:へ|に|まで)?\\s*(?:の)?\\s*(?:通勤|通学|アクセス|行き|出)\\s*(?:し)?\\s*やす(?:い|く)`, "g"))) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOf(m[1]);
    if (!bases.length) continue;
    const st = bases.flatMap((b) => names(stationsDirectTo({ station: b, mode: "direct", maxMinutes: 15 }, { maxMinutes: 15 })));
    hits.push({ kind: "soft", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${m[1]}へ通いやすい＝乗り換え無しの電車15分（竹内さんの決め 26）` });
  }
  // ⑱（竹内さんの決め 12/02 夕）「市内に電車で30分以内」＝梅田となんばのどちらからでも（乗り換え無し・N分）
  for (const m of raw.matchAll(/(?:大阪)?市内\s*(?:に|へ|まで)\s*(?:電車|地下鉄)?\s*で?\s*(\d{1,2})\s*分/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const n = Number(m[1]);
    const bases = ["梅田", "なんば"].map((b) => knownStation(b)).filter((x): x is string => !!x);
    const st = bases.flatMap((b) => names(stationsDirectTo({ station: b, mode: "direct", maxMinutes: n }, { maxMinutes: n })));
    hits.push({ kind: "ride_minutes", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `市内に電車で${n}分＝梅田・なんばのどちらからでも（竹内さんの決め 12/02）` });
  }
  // ⑬（竹内さんの決め 12/02 夕）「野田阪神駅・住之江駅へ乗り換え1回で行けるところ」「谷町四丁目に乗り換え一回以内」＝時間の上限なしで乗り換え1回までの駅（L2 station-direct.stationsWithinTransfers）
  // 2026-12-05 作業員D: 旧の正規表現（入れ子の繰り返し）は駅を「・」で長く並べた文で指数的に遅くなった（100字で18秒・380字の列では終わらない＝
  //   PROPERTY_CONDITION_TIERS=all の本番で条件の段を作る所が CPU で固まる）。「乗り換え1回」を先に探して前を読む形にした（答えは旧と同じ・transfer1Matches）
  for (const m of transfer1Matches(raw)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = [...new Set(m[1].split(/[・と]/).map((w) => w.trim()).filter(Boolean).flatMap((w) => basesOf(w)))];
    if (!bases.length) continue;
    const st = bases.flatMap((b) => names(stationsWithinTransfers(placeOrStation(b, [b]), 1)));
    hits.push({ kind: "transfer1", phrase: m[0], base: bases, stations: [...new Set([...bases, ...st])], wards: [], why: `${bases.join("・")}へ乗り換え1回まで（時間の上限なし・竹内さんの決め 12/02）` });
  }
  // ⑮「環状線圏内」「環状線の内側」＝環状線の駅＋内側の駅（L2 station-direct.stationsInsideLoop）
  for (const m of raw.matchAll(/(?:大阪)?環状線\s*(?:の)?\s*(?:圏内|内側|内|エリア内)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    hits.push({ kind: "loop", phrase: m[0], base: [], stations: names(stationsInsideLoop()), wards: [], why: "環状線圏内＝環状線の駅＋内側の駅（竹内さんの決め 12/02）" });
  }
  // ⑯「北新地(梅田)と難波の間」＝両方に乗り換えなし15分以内の駅（積・L2 station-direct.stationsBetween）
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,10}?)(?:駅)?\s*(?:[（(][^）)]{1,8}[）)])?\s*と\s*([^\s、,・/／()（）]{1,10}?)(?:駅)?\s*(?:の)?\s*(?:間|あいだ)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const a = basesOf(m[1].split(/など|等|や/).pop() ?? m[1]), b = basesOf(m[2]);
    if (!a.length || !b.length) continue;
    // 竹内さんの答え 12/12 Q2（AREA_RANGE_FROM_TO）: 「AとBの間」も両端を含む間の駅（⑯の「両方に乗り換えなし15分以内」を上書き）。線で結べない時は今までの⑯
    const rr = areaRangeFromToOn() ? readAreaFromTo(m[0]) : null;
    if (rr) { hits.push({ kind: "between", phrase: m[0], base: [...a, ...b], stations: [...new Set(rr.stations)], wards: [], why: rr.why.replace(/から(.+?)まで＝/, "と$1の間＝") }); continue; }
    const st = names(stationsBetween(placeOrStation(m[1], a), placeOrStation(m[2], b)));
    hits.push({ kind: "between", phrase: m[0], base: [...a, ...b], stations: [...new Set([...a, ...b, ...st])], wards: [], why: `${a.join("・")}と${b.join("・")}の間＝両方に乗り換えなし15分以内の駅（竹内さんの決め 12/02）` });
  }
  // 2026-12-05 作業員D（AREA_PLAN_MORE_FORMS・既定 off・竹内さんの答え Q1〜Q9・C の正解の束の残り）: 線沿い・付近は府の分かる大阪府内の駅だけ・同じ名前の別の駅の隣を外す・区間・徒歩・km・地下鉄で N 分・区から車
  if (areaPlanMoreFormsOn()) {
    for (const h of hits) if (h.kind === "line") h.stations = h.stations.filter(inOsaka);
    for (const h of hits) if (h.kind === "near") h.stations = dropSplitNeighbors(h.base, h.stations, raw);
    hits.push(...readMoreAreaPhrases(raw, hits, knownStation, basesOf));
  }
  // 2026-12-11 作業員C（竹内さん 12/11「駅の部分の距離の…電車と自転車とかの判断の強化・他のパターンも」・AREA_MODE_DIST 既定 off）: 本番の型の洗い出しで読めなかった3つ
  if (areaModeDistOn()) hits.push(...readModeDistMore(raw, hits, used));
  // 2026-12-11 作業員C（竹内さん Q4・AREA_MODE_DIST_MORE 既定 off）: 「X駅から徒歩圏内」＝徒歩20分
  if (more) hits.push(...readWalkZone(raw, used));
  // ⑤ 周辺の付かない「ミナミ」「キタ」も起点の駅に
  for (const p of PLACE_BASES) {
    if (!p.re.test(raw) || hits.some((h) => p.re.test(h.phrase))) continue;
    const bases = p.bases.map(normStation).filter((b) => STATION_LINES.has(b));
    hits.push({ kind: "place", phrase: p.name, base: bases, stations: bases, wards: [], why: `${p.name}＝${bases.join("・")}を起点（竹内さんの決め 12/02）` });
  }
  return hits;
}
/** ⑬ の旧の正規表現（試験で新旧を比べるためだけに残す・本番では使わない＝長い並びで指数的に遅い） */
export const TRANSFER1_OLD_RE = /((?:[^\s、,/／()（）]{1,10}?(?:駅)?\s*[・と]\s*)*[^\s、,/／()（）]{1,10}?)(?:駅)?\s*(?:へ|に|まで|から)?\s*(?:は)?\s*乗り?換え?\s*(?:1|１|一)\s*回(?:以内|まで)?/g;
const TRANSFER1_TAIL_RE = /乗り?換え?\s*(?:1|１|一)\s*回(?:以内|まで)?/g;
/**
 * ⑬「A駅・B駅へ乗り換え1回」の一致（答えは TRANSFER1_OLD_RE と同じ・指数的に遅くならない形）。
 *   旧の正規表現は、一致できない始まりの位置ごとに語の分け方を全部試すので、駅を「・」で長く並べた文で止まらなくなる。
 *   → 「乗り換え1回」を先に探し、その前で旧の一致が始まれる一番左（区切り＝空白・読点・括弧・／の後ろで、10字を超える語の後ろ。
 *     旧の {1,10}? は語の途中から始まれるので、長い語はその終わりの10字から）を数え、そこから数字だけ手前から旧の正規表現をその位置に固定して当てる。
 *   違い: 旧は「乗り換え1回」が区切り無しで2つ続く時に1つの長い一致にした（貪欲）。新は1つずつ（実物の文には無い形）
 */
export function transfer1Matches(raw: string): Array<{ 0: string; 1: string; index: number }> {
  const out: Array<{ 0: string; 1: string; index: number }> = [];
  let floor = 0;
  // 空白は「・」「と」の後ろなら旧でも並びが続く（\s*）ので区切りに数えない（始まりの下の限りを数えるだけ・答えは旧の正規表現をその位置に当てて決める）
  const SEP = /[、,/／()（）]/;
  for (const t of raw.matchAll(TRANSFER1_TAIL_RE)) {
    const k = t.index ?? 0;
    if (k < floor) continue;
    const end = k + t[0].length;
    // 旧の一致の後ろ（駅・助詞・空白）を外した所から、区切りまで戻る（「…までに 乗り換え1回」の空白は旧でも後ろの側）
    const sfx = raw.slice(floor, k).match(/(?:駅)?\s*(?:へ|に|まで|から)?\s*(?:は)?\s*$/);
    let segStart = k - (sfx ? sfx[0].length : 0);
    while (segStart > floor && !SEP.test(raw[segStart - 1])) segStart--;
    const seg = raw.slice(segStart, k);
    const words = seg.split(/(?<=[・と])/);
    let lo = segStart;
    for (let j = words.length - 1; j >= 0; j--) {
      const w = words[j];
      const core = j === words.length - 1 ? w.replace(/(?:駅)?\s*(?:へ|に|まで|から)?\s*(?:は)?\s*$/, "") : w.replace(/(?:駅)?\s*[・と]\s*$/, "");
      const wStart = segStart + words.slice(0, j).join("").length;
      if (core.length <= 10) { lo = wStart; continue; }
      lo = wStart + core.length - 10;
      break;
    }
    const hay = raw.slice(0, end);
    for (let p = Math.max(segStart, lo - 12); p < k; p++) {
      const re = new RegExp(TRANSFER1_OLD_RE.source, "y");
      re.lastIndex = p;
      const m = re.exec(hay);
      if (!m) continue;
      out.push({ 0: m[0], 1: m[1], index: p });
      floor = p + m[0].length;
      break;
    }
  }
  return out;
}

/** 起点の語が無い言い方（「…周辺、車で30分」）は、前の節の一番後ろの駅・地名を起点にする */
function baseBefore(raw: string, idx: number): string[] {
  const words = raw.slice(0, idx).split(/[、,，。・\s／/()（）]+/).map((w) => w.replace(/(?:なので|ので|だから|ですが|で|が|は|に|も)$/, "").replace(/(?:駅)?(?:の)?(?:周辺|付近|辺り|あたり|近辺|エリア)$/, "").trim()).filter(Boolean);
  for (let k = words.length - 1; k >= 0; k--) { const b = basesOf(words[k]); if (b.length) return b; }
  return [];
}
/** 地名（ミナミ・キタ）はそのまま L2 の起点の表に渡す・駅は読めた駅名 */
function placeOrStation(word: string, bases: string[]): string {
  const p = PLACE_BASES.find((x) => x.re.test(word));
  return p ? p.name : bases[0];
}
