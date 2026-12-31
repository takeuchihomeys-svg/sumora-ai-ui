// app/lib/area-second-tier.ts — 条件の段（condition_tiers）の tiers[] にエリア（area）を足す。件数が少ない時に第二のエリアで探し直すための材料
//
// 2026-12-08 夜 作業員D（竹内さんの決め 12/08 夕「エリアも第一／第二に分け、件数が少ない時は第二のエリアで探し直す」・案B・統括役の頼み）。
//   実物（12/08 夕の数え・読むだけ）: スタッフが件数の少ない時に自分でエリアを広げた13会話のうち8会話が「隣の駅」「同じ沿線」
//   （83391dda・64380907・2c0222c2・ab7ea742・021c9269・37677382・51bdf318・fff5b6a3）。お客様が順を書いた人は約13人（397c60bc・217a4b44・512af5e5 ほか）。
//
// ■ 決まり（推測で足さない）
//   1. お客様が順を書いた時はその通り: 「第二希望: 〜」「〜なければ〜」「〜も検討可・〜でも可」（AREA_SECOND_RE の節）・「〜でなくても可」。
//      「〜でなくても可」で代わりの場所を書いていない時（「西中島南方じゃなくても可」）は、その駅の同じ路線の前後1駅。
//      「優先」「できれば」「ベスト」「尚良い」は、残りがもう第一に入っている＝第二に足す物が無い（第一を変えない決まり）。
//   2. 駅だけで書いた人（区・市・沿線・地域・通勤の言い方が無い）は、書いた駅の同じ路線の前後1駅（STATION_AROUND_ADJ と同じ部品
//      desired-area-stations.stationAroundStations・同じ名前の駅は両方の路線）。
//   3. 第二から第一の駅・区を外す。NG・以外の駅・区も外す。
//   4. 区・市・沿線で書いた人と、「どこでも」「問わない」を書いた人（「最悪どこでも」）は第二を作らない。
//   5. 第一は変えない（tiers[0].area は今の condition_tiers.area の stations・wards のまま）。
//
// ■ 形（拡張は tiers[].area を読む）: area-second-tier の TierArea（condition-tiers.ts）。
//   エリアだけを替えた第二の段は stations＝第二の分だけ（第一はもう探した）。間取り等も替えた第二の段は stations＝第一∪第二。
//
// ■ スイッチ AREA_SECOND_TIER（既定 off）。API の出口（property-customers ?id=・search-params）だけで付ける＝ブレイン・カルテ・保存した段は変わらない。
import type { SupabaseClient } from "@supabase/supabase-js";
import { stagedOn, STAGE_OFF } from "./switch-stage";
import { parseAreaWant } from "./area-want";
import { normStation, normWard } from "./osaka-geo";
import { stationAroundStations } from "./desired-area-stations";
import { stationTokenOf, type StationTokenIndex } from "./station-token-index";
import { WARD_CODE_MAP } from "./ward-codes";
import { transitData } from "./transit-route";
import { THROUGH_RUN_PARTNERS, throughRunKeepHint, lineAlongNoThroughRunOn } from "./station-direct";
import { rangeLineSecondOf } from "./area-range-line-second";
import { AREA_SECOND_RE, type ConditionTiers, type ConditionTier, type TierArea } from "./condition-tiers";

type Env = Record<string, string | undefined>;
export const areaSecondTierOn = (env: Env = typeof process !== "undefined" ? process.env : {}) => stagedOn("AREA_SECOND_TIER", env, STAGE_OFF);

export type AreaSecond = { stations: string[]; wards: string[]; from: "order" | "adjacent" | "line"; why: string };

/**
 * 2026-12-09 1時すぎ 竹内さん「駅＋沿線で書いた人の第二のエリアを、同じ沿線まで広げてよい」（統括役経由）。
 *   「忍ケ丘駅周辺(片町線沿線付近)」「御堂筋線沿いの江坂駅あたり」のように駅と沿線の両方を書いた人は、第二＝その沿線の駅（第一の駅は外す）。
 *   沿線の範囲: スタッフの実物（51bdf318・件数の少ない時に忍ケ丘から片町線の野崎・住道・放出・鴫野まで広げて送った）で、書いた駅から8駅まで。
 *   書いた駅を通る路線だけ（「片町線」が直通の JR東西線にも当たるが、忍ケ丘を通らない JR東西線の北新地 等は入れない）。
 *   乗り換えの先（京橋から別の線・都島・関目高殿 等）へは広げない＝沿線の駅だけ。地域・読めない語・区間が混ざる時は作らない（区は第一のまま）
 */
export const LINE_SECOND_MAX_STOPS = 8;
export const LINE_NEAR_RE = /周辺|付近|あたり|辺り|近く|沿い|沿線/;
export function lineSecondStationsOf(raw: string, idx: StationTokenIndex): { stations: string[]; base: string[]; lines: string[] } | null {
  const t = nf(raw);
  // 区を並べて書いた人（実物 c5622599＝会話 51bdf318「忍ケ丘駅周辺(片町線沿線付近)・…・都島区・大阪市旭区」）も駅＋沿線の部分で作る（区は第一のまま）
  if (AREA_ANYWHERE_RE.test(t)) return null;
  // 全件の数え（12/09 未明・403行）で目で読んで絞った: 区間（「中津から江坂」「湊～高石」）は沿線の範囲を書いた人＝作らない。
  //   駅の近さ（周辺・付近・あたり）か沿い・沿線の言葉がある時だけ（「谷町線、千日前線、鶴橋駅」「阪神線 大阪環状線 御堂筋線」の様に線を場所として並べた人は作らない）
  if (/[〜~～]|から.*(?:まで|間)|の間/.test(t) || !LINE_NEAR_RE.test(t)) return null;
  const w = parseAreaWant(t);
  // 同じ線を2回書いた人（51bdf318「忍ケ丘駅周辺(片町線沿線付近)・忍ケ丘駅周辺(片町線…」）は1つに数える
  const lineWords = w.lines.filter((x) => !COMPANY_ONLY_RE.test(x.word.trim())).filter((x, i, xs) => xs.findIndex((y) => y.lines.join() === x.lines.join()) === i);
  if (lineWords.length !== 1) return null;
  // 線の名前の中の駅の字（「大阪環状線」の大阪）は書いた駅にしない
  const stWords = w.stations.filter((s) => !lineWords.some((l) => l.word.includes(s.word)));
  if (!stWords.length || stWords.length > 3 || w.places.length || w.regions.length || w.unread.length || w.anchors.length || w.directions.length) return null;
  const base = stWords.map((s) => stationTokenOf(s.station, idx)).filter((x): x is string => !!x);
  if (!base.length) return null;
  const baseKeys = new Set(base.map(key));
  const out: string[] = [], used: string[] = [];
  // 竹内さんの決め（12/09 その2・LINE_ALONG_NO_THROUGH_RUN）: 直通の別の線（御堂筋線に対する北大阪急行）は、江坂より北の手がかりが無ければ入れない
  const noThrough = lineAlongNoThroughRunOn();
  for (const l of lineWords) for (const line of l.lines) {
    if (noThrough && l.lines.some((x) => (THROUGH_RUN_PARTNERS[x] ?? []).includes(line)) && !throughRunKeepHint(line, t)) continue;
    const order = lineStationsOf(line, idx);
    const pos = order.map((s, i) => (baseKeys.has(key(stationTokenOf(s, idx) ?? s)) ? i : -1)).filter((i) => i >= 0);
    if (!pos.length) continue; // 書いた駅を通らない路線（直通の別の線）は入れない
    uniqPush(used, line);
    order.forEach((s, i) => { if (pos.some((p) => Math.abs(p - i) <= LINE_SECOND_MAX_STOPS)) { const tk = stationTokenOf(s, idx); if (tk && !baseKeys.has(key(tk))) uniqPush(out, tk); } });
  }
  return out.length ? { stations: out, base, lines: used } : null;
}

// 「蒲生4丁目」と「蒲生四丁目」は同じ駅（監査 06db94a8）
const KANJI_DIGIT = "〇一二三四五六七八九";
const key = (s: string) => { const x = String(s ?? "").replace(/(\d)(?=丁目)/g, (d) => KANJI_DIGIT[Number(d)]); return normStation(x) || x; };
const uniqPush = (xs: string[], x: string) => { if (x && !xs.includes(x)) xs.push(x); };
const nf = (s: string) => String(s ?? "").normalize("NFKC");

/** 第二を作らない言い方（どこでも・問わない＝聞く） */
export const AREA_ANYWHERE_RE = /どこでも|問わない|こだわらない|お任せ|おまかせ/;
/** 足す物が無い順の言い方（残りはもう第一に入っている） */
export const AREA_PREFER_ONLY_RE = /尚(?:いい|良い)|なお(?:いい|良い)/;
/** 「〜でなくても可」 */
const NAKUTEMO_RE = /^(.*?)(?:じゃ|では|で)(?:なくても|無くても)(.*)$/;
/** 「第二希望: 〜」（次の「第N希望」か「、〇〇:」の見出しまで） */
const SECOND_LABEL_RE = /第\s*[二2]\s*(?:希望|候補)\s*(?:は)?\s*[:：]?\s*([\s\S]*?)(?=第\s*[一1三3]\s*(?:希望|候補)|[、,]\s*[^、,:：]{1,10}[:：]|$)/;
/** 「〜なければ〜」 */
const NAKEREBA_RE = /(?:が)?(?:なければ|無ければ|なかったら|無かったら|ない場合(?:は)?|無い場合(?:は)?)\s*[、,]?\s*([^。]+)$/;

/** 路線の駅の並び（line_stations が読めない時は transit-route の並び） */
function lineStationsOf(line: string, idx: StationTokenIndex): string[] {
  return idx.lineOrder?.[line] ?? transitData().lines[line] ?? [];
}
const COMPANY_ONLY_RE = /^(?:阪急|阪神|京阪|近鉄|南海|JR|地下鉄|メトロ|大阪メトロ)$/;
const OSAKA_CITY_WARDS = Object.keys(WARD_CODE_MAP).filter((w) => w.startsWith("大阪市"));

/** 言葉の場所（駅・区・沿線の駅・地域の区）。以外の駅・区は外す（純関数） */
export function areaPlacesOf(text: string, idx: StationTokenIndex): { stations: string[]; wards: string[] } {
  const w = parseAreaWant(nf(text));
  const stations: string[] = [], wards: string[] = [];
  for (const s of w.stations) { const t = stationTokenOf(s.station, idx); if (t) uniqPush(stations, t); }
  // 「阪急 神崎川、園田、塚口」の「阪急」は駅の前置き（会社の名前だけ）＝沿線の全部にしない（監査 512af5e5）
  for (const l of w.lines.filter((x) => !(w.stations.length && COMPANY_ONLY_RE.test(x.word.trim())))) for (const line of l.lines) for (const s of lineStationsOf(line, idx)) { const t = stationTokenOf(s, idx); if (t) uniqPush(stations, t); }
  for (const x of w.wards) uniqPush(wards, x);
  for (const r of w.regions) for (const x of r.kind === "osaka_city" ? OSAKA_CITY_WARDS : r.wards ?? []) uniqPush(wards, x);
  const exS = new Set(w.exclude.stations.map(key)), exW = new Set(w.exclude.wards);
  return { stations: stations.filter((s) => !exS.has(key(s))), wards: wards.filter((x) => !exW.has(x)) };
}

/** 駅の同じ路線の前後1駅（STATION_AROUND_ADJ と同じ部品・同じ名前の駅は両方の路線・純関数） */
export function adjacentStationsOf(stations: ReadonlyArray<string>, idx: StationTokenIndex): string[] {
  const out: string[] = [];
  const own = new Set(stations.map(key));
  for (const s of stations) for (const t of stationAroundStations(`${s}駅周辺`, idx) ?? []) if (!own.has(key(t))) uniqPush(out, t);
  return out;
}

/**
 * 駅だけで書いた希望か（区・市・沿線・地域・地名・通勤の言い方・読めない言葉が無い）。
 *   区間（「梅田〜大国町」「中津〜本町」）・「線」は沿線で書いた人＝作らない。車・電車・まで・自転車・乗り換え（行き先の言い方）も作らない（監査 488ffa72・e4b0db0d・051bb9aa）。
 *   言い方（phrases）は「周辺・付近」（near）だけ許す。駅と書いていない区・市（「大阪堺市宿院駅」の堺市＝監査 f5948377）も作らない
 */
export const AREA_NOT_STATION_ONLY_RE = /[〜~～]|線|車|電車|まで|自転車|乗り?換え|乗換|[1一]本|圏内/;
export function stationOnlyArea(raw: string, phraseKinds: ReadonlyArray<string> = []): string[] | null {
  if (AREA_NOT_STATION_ONLY_RE.test(nf(raw)) || phraseKinds.some((k) => k !== "near")) return null;
  const w = parseAreaWant(nf(raw));
  if (!w.stations.length || w.wards.length || w.lines.length || w.places.length || w.regions.length || w.unread.length || w.anchors.length) return null;
  if ((w.rideLines?.length ?? 0) || w.directions.length || w.taxiKm != null) return null;
  // 「堺市」のように区・市の名前でもある駅を「駅」と書かずに書いた時は、区・市か駅か決められない＝作らない（「太子橋今市」は市の名前ではないので駅）
  if (w.stations.some((s) => /[区市]$/.test(s.word) && (!!normWard(s.word) || /^(?:堺|大阪|京都|神戸)市$/.test(s.word)) /* 区を持つ市は normWard に無い */ && !nf(raw).includes(`${s.word}駅`))) return null;
  return w.stations.map((s) => s.station);
}

/**
 * 第二のエリア（純関数）。作らない時は null。
 *   raw: エリアの元の言葉（condition_tiers.area.raw）・secondTexts: 段の「〜も検討可」の節（parts の area・second）・first: 第一の駅・区
 */
/**
 * 2026-12-27 統括役（竹内さん 12/27 01時台「前後１駅などは広げて検索で補える…第二希望ちゃんとあればいれるかたち」・KB a4fa6861）:
 *   o.customerOnly（段の印 second_rule「customer_only」）の時は、推測の第二（駅だけの人の前後1駅・「〜でなくても可」で代わりの場所が無い時の前後1駅）を作らない。
 *   お客様が書いた順・「〜も検討可」・沿線（12/09）・線（12/12）は今まで通り。o.explicitTexts＝お客様が「第二希望」と書いた場所（condition-tiers の explicit の部品）
 */
export function areaSecondOf(raw: string, secondTexts: ReadonlyArray<string>, first: { stations: ReadonlyArray<string>; wards: ReadonlyArray<string>; phrases?: ReadonlyArray<{ kind: string }> }, idx: StationTokenIndex, o?: { customerOnly?: boolean; explicitTexts?: ReadonlyArray<string> }): AreaSecond | null {
  const kinds = (first.phrases ?? []).map((h) => h.kind);
  const t = nf(raw).trim();
  if (!t || AREA_ANYWHERE_RE.test(t)) return null;
  // 2026-12-12 作業員S2（竹内さんの答え 12/12「範囲が第一・沿線は第二」・AREA_RANGE_LINE_SECOND 既定 off・実物 79f97cea）:
  //   「御堂筋線梅田～大国町までの間 御堂筋線が繋がってれば他の駅でも」＝第二は書き添えの線の駅（第一の範囲の駅を外す・直通の北大阪急行は入れない）
  {
    const rls = rangeLineSecondOf(t);
    if (rls) {
      const own = new Set([...rls.first, ...first.stations].map(key));
      const stations: string[] = [];
      for (const line of rls.lines) for (const s of lineStationsOf(line, idx)) { const tk = stationTokenOf(s, idx); if (tk && !own.has(key(tk))) uniqPush(stations, tk); }
      return stations.length ? { stations, wards: [], from: "line", why: `「${rls.qualifier}」＝${rls.lines.map((l) => l.replace(/^大阪市高速軌道/, "")).join("・")}の他の駅（第一の範囲 ${rls.rangePhrase} を外す・竹内さんの答え 12/12「範囲が第一・沿線は第二」）` } : null;
    }
  }
  const st: string[] = [], wd: string[] = [];
  const add = (p: { stations: string[]; wards: string[] }) => { p.stations.forEach((x) => uniqPush(st, x)); p.wards.forEach((x) => uniqPush(wd, x)); };
  const whys: string[] = [];
  let ordered = false;
  // 0. お客様が「第二希望」と書いた場所（読めなくても順は書いた＝前後1駅・沿線で埋めない）
  for (const x of o?.explicitTexts ?? []) {
    ordered = true;
    const p = areaPlacesOf(x, idx);
    if (p.stations.length || p.wards.length) { add(p); whys.push(`お客様が「第二希望」と書いた場所（${nf(x).trim().slice(0, 30)}）`); }
  }
  // 1. お客様が書いた順
  const lab = t.match(SECOND_LABEL_RE);
  if (lab && lab[1].trim()) { ordered = true; add(areaPlacesOf(lab[1], idx)); whys.push(`「第二希望」に書いた場所（${lab[1].trim().slice(0, 30)}）`); }
  const nk = t.match(NAKEREBA_RE);
  if (nk && nk[1].trim()) { ordered = true; add(areaPlacesOf(nk[1], idx)); whys.push(`「なければ」の後に書いた場所（${nk[1].trim().slice(0, 30)}）`); }
  const texts = [...new Set([...secondTexts, ...t.split(/[、,，。()（）]/).filter((c) => NAKUTEMO_RE.test(c) && AREA_SECOND_RE.test(c))])];
  for (const c0 of texts) {
    const c = nf(c0).trim();
    if (!c || AREA_PREFER_ONLY_RE.test(c)) continue;
    // 強さの言葉の「でも」「など」「妥協」だけの節（「大阪市内でも〜離れたエリアだと不便」）は順の言い方にしない（監査 0177e9ed）。〜も検討可・〜でも可・〜でなくても だけ
    if (!NAKUTEMO_RE.test(c) && !AREA_SECOND_RE.test(c)) continue;
    ordered = true;
    const m = c.match(NAKUTEMO_RE);
    if (m) {
      const alt = areaPlacesOf(m[2], idx);
      // 「天王寺じゃなくても御堂筋線でも可」の天王寺は第一＝第二の御堂筋線の駅から外す（監査 f193d13d）
      const own = new Set(areaPlacesOf(m[1], idx).stations.map(key));
      alt.stations = alt.stations.filter((x) => !own.has(key(x)));
      if (alt.stations.length || alt.wards.length) { add(alt); whys.push(`「${c.slice(0, 30)}」の代わりの場所`); continue; }
      // 2026-12-27 統括役（customerOnly）: 代わりの場所が無い＝第二希望にしない（前後1駅は広げて検索で補う）
      if (o?.customerOnly) { whys.push(`「${c.slice(0, 30)}」＝代わりの場所が無い（第二希望にしない・広げて検索で補う）`); continue; }
      const base = areaPlacesOf(m[1], idx).stations;
      add({ stations: adjacentStationsOf(base, idx), wards: [] });
      whys.push(`「${c.slice(0, 30)}」＝代わりの場所が無いので同じ路線の前後1駅`);
      continue;
    }
    add(areaPlacesOf(c.replace(AREA_SECOND_RE, ""), idx));
    whys.push(`「${c.slice(0, 30)}」（〜も検討可・〜でも可）`);
  }
  let from: AreaSecond["from"] = "order";
  // 1.5 駅と沿線の両方を書いた人はその沿線の駅（12/09 竹内さん・お客様が順を書いた時はそちら）
  //   2026-12-27 統括役（customerOnly）は作らなかった → 2026-12-28 作業員W1（#2024 ①・竹内さん 12/28 14時台「サーバー側至急やっていって」・KB c5783a7b・a4fa6861）:
  //   沿線の駅（12/09 の決め）はお客様が「駅」と「沿線」を両方書いた言葉の第二＝customerOnly でも作る（段の origin は customer・withTierAreas）。
  //   推測の第二＝前後1駅（下の 2.）と「〜でなくても」で代わりの場所が無い時の前後1駅（上）は今まで通り customerOnly では作らない
  if (!ordered) {
    const ln = lineSecondStationsOf(t, idx);
    if (ln) {
      const firstKeys0 = new Set([...first.stations, ...ln.base].map(key));
      const stations = ln.stations.filter((s) => !firstKeys0.has(key(s)));
      return stations.length ? { stations, wards: [], from: "line", why: `駅と沿線で書いた希望（${ln.base.join("・")}・${ln.lines.join("・")}）の沿線の駅・書いた駅から${LINE_SECOND_MAX_STOPS}駅まで（竹内さんの決め 12/09）` } : null;
    }
  }
  // 2. 駅だけで書いた人は前後1駅（お客様が順を書いた時はそちら）
  //   2026-12-27 統括役（customerOnly）: 作らない（前後1駅は第一の広げて検索で補う・竹内さん 12/27 01時台）
  if (!ordered && !o?.customerOnly) {
    const written = stationOnlyArea(t, kinds);
    if (!written) return null;
    const base = written.map((s) => stationTokenOf(s, idx)).filter((x): x is string => !!x);
    add({ stations: adjacentStationsOf(base, idx), wards: [] });
    from = "adjacent";
    whys.push(`駅で書いた希望（${base.join("・")}）の同じ路線の前後1駅（竹内さんの決め 12/08 夕）`);
  }
  // 3. 第一の駅・区を外す
  const firstKeys = new Set(first.stations.map(key));
  const firstWards = new Set(first.wards);
  if (from === "adjacent") for (const s of stationOnlyArea(t, kinds) ?? []) firstKeys.add(key(s));
  // お客様が書いた語そのもの（駅の表で読めなかった「蒲生4丁目」も）は第一＝第二に入れない（監査 06db94a8）
  //   順の言い方（「第二希望: 吹田駅」）の時は書いた語に第二の場所も入るので、駅だけで書いた人（前後1駅）の時だけ
  if (from === "adjacent") for (const p of t.split(/[、,，・/／\s()（）.]+/)) { const w = p.replace(/駅$/, "").trim(); if (w) firstKeys.add(key(w)); }
  const stations = st.filter((s) => !firstKeys.has(key(s)));
  const wards = wd.filter((w) => !firstWards.has(w));
  if (!stations.length && !wards.length) return null;
  return { stations, wards, from, why: whys.join("／") };
}

/**
 * 段に area を付ける（純関数）。第一はいつも今の area のまま。第二があれば第二の段に付ける（無ければエリアだけを替えた第二の段を作る）。
 *   2026-12-28 作業員W1（#2024 ③・KB b85c5702）: 段は rank で引く（第三希望だけの人の tiers[1] は段3）。新しく作る第二の段は第一のすぐ後（段3の前）。
 *   third＝お客様が「第三希望」と書いた場所（areaThirdOf）。段3がエリアを替えていて読めない時は探さない（hold・第一の場所で代わりに探さない＝第二と同じ）
 */
export function withTierAreas(t: ConditionTiers, second: AreaSecond | null, third?: AreaSecond | null): ConditionTiers {
  if (!t.area || !t.tiers.length) return t;
  const first: TierArea = { stations: [...t.area.stations], wards: [...t.area.wards], added: null, from: "first", why: "第一（今のエリアの駅・区のまま）" };
  const tiers: ConditionTier[] = t.tiers.map((x) => ({ ...x, area: first }));
  const tailOf = (rk: string, a: AreaSecond) => `エリアの${rk}: ${[...a.stations, ...a.wards.map((w) => w.replace(/^大阪市/, ""))].slice(0, 8).join("・")}${a.stations.length + a.wards.length > 8 ? ` ほか（計${a.stations.length + a.wards.length}）` : ""}`;
  // 段（第二・第三）に場所を付ける: お客様が書いた場所は間取り等も替えた段でもその場所だけ（第一の場所を足さない）
  const placeOn = (tx: ConditionTier, a: AreaSecond, rk: string): ConditionTier => {
    const added = { stations: [...a.stations], wards: [...a.wards] };
    const areaOnly = tx.changed.every((c) => c === "area") || (t.second_rule === "customer_only" && (tx.said ?? []).some((x) => x.item === "area"));
    return {
      ...tx,
      changed: tx.changed.includes("area") ? tx.changed : [...tx.changed, "area"],
      area: areaOnly
        ? { stations: added.stations, wards: added.wards, added, from: a.from, why: a.why }
        : { stations: [...first.stations, ...added.stations], wards: [...first.wards, ...added.wards], added, from: a.from, why: `${a.why}（間取り等も替えた段なので第一の場所も探す）` },
      line: `${tx.line}／${tailOf(rk, a)}`,
    };
  };
  if (second) {
    const i2 = tiers.findIndex((x) => x.rank === 2);
    if (i2 >= 0) {
      // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: お客様が「第二希望」と書いた場所は、間取り等も替えた段でもその場所だけ（第一の場所を足さない）
      tiers[i2] = placeOn(tiers[i2], second, "第二");
    } else {
      // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: 印 customer_only の段では、ここに来る第二はお客様の言葉だけ（推測の前後1駅は areaSecondOf が作らない・沿線の駅は 12/09 の決めでお客様の言葉）＝origin customer
      const added = { stations: [...second.stations], wards: [...second.wards] };
      tiers.splice(1, 0, { ...tiers[0], rank: 2, changed: ["area"], area: { stations: added.stations, wards: added.wards, added, from: second.from, why: second.why }, line: `第二: ${tailOf("第二", second)}`, ...(t.second_rule === "customer_only" ? { origin: "customer" as const } : {}) });
    }
  }
  // 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: お客様が書いた第二希望の場所が読めない＝その段は探さない（第一の場所で代わりに探すと同じ検索の繰り返し）
  const j2 = tiers.findIndex((x) => x.rank === 2);
  if (!second && t.second_rule === "customer_only" && j2 >= 0 && (tiers[j2].said ?? []).some((x) => x.item === "area")) {
    tiers[j2] = { ...tiers[j2], area: { stations: [], wards: [], added: null, from: "order", why: "お客様が書いた第二希望の場所が駅・区の表で読めない" }, hold: "第二希望の場所が読めない（要確認・第一の場所で代わりに探さない）" };
  }
  // 段3（第三希望）: お客様が書いた場所があればそこだけ・読めなければ探さない（hold）
  const j3 = tiers.findIndex((x) => x.rank === 3);
  if (j3 >= 0 && (tiers[j3].said ?? []).some((x) => x.item === "area")) {
    tiers[j3] = third
      ? placeOn(tiers[j3], third, "第三")
      : { ...tiers[j3], area: { stations: [], wards: [], added: null, from: "order", why: "お客様が書いた第三希望の場所が駅・区の表で読めない" }, hold: "第三希望の場所が読めない（要確認・第一の場所で代わりに探さない）" };
  }
  return { ...t, tiers };
}

/** 2026-12-28 作業員W1（#2024 ③）: お客様が「第三希望」と書いた場所（駅・区・第一の場所は外す）。読めない・書いていない時は null（純関数） */
export function areaThirdOf(texts: ReadonlyArray<string>, first: { stations: ReadonlyArray<string>; wards: ReadonlyArray<string> }, idx: StationTokenIndex): AreaSecond | null {
  const st: string[] = [], wd: string[] = [], whys: string[] = [];
  for (const x of texts) {
    const p = areaPlacesOf(x, idx);
    if (!p.stations.length && !p.wards.length) continue;
    p.stations.forEach((s) => uniqPush(st, s)); p.wards.forEach((w) => uniqPush(wd, w));
    whys.push(`お客様が「第三希望」と書いた場所（${nf(x).trim().slice(0, 30)}）`);
  }
  const firstKeys = new Set(first.stations.map(key)), firstWards = new Set(first.wards);
  const stations = st.filter((s) => !firstKeys.has(key(s))), wards = wd.filter((w) => !firstWards.has(w));
  if (!stations.length && !wards.length) return null;
  return { stations, wards, from: "order", why: whys.join("／") };
}

/** 第二のエリアの材料（段の「〜も検討可」の節）。2026-12-27: お客様が「第二希望」と書いた場所（explicit）は explicitSecondAreaTextsOf で別に渡す */
export function secondAreaTextsOf(t: ConditionTiers): string[] {
  return (t.parts ?? []).filter((p) => p.item === "area" && p.strength === "second" && !p.explicit).map((p) => p.text);
}
/** 2026-12-27 統括役（SECOND_PREF_CUSTOMER_ONLY）: お客様が「第二希望」と書いた場所 */
export function explicitSecondAreaTextsOf(t: ConditionTiers): string[] {
  return (t.parts ?? []).filter((p) => p.item === "area" && p.strength === "second" && p.explicit).map((p) => p.text);
}
/** 2026-12-28 作業員W1（#2024 ③）: お客様が「第三希望」と書いた場所 */
export function explicitThirdAreaTextsOf(t: ConditionTiers): string[] {
  return (t.parts ?? []).filter((p) => p.item === "area" && p.strength === "third" && p.explicit).map((p) => p.text);
}

/** API の出口で呼ぶ: スイッチ on の時だけ、駅の表を読んで tiers[].area を付ける（読めない・時間切れは元のまま） */
export async function withAreaSecondTier(sb: SupabaseClient, tiers: ConditionTiers | null, env?: Env): Promise<ConditionTiers | null> {
  if (!tiers?.area || !tiers.tiers?.length || !areaSecondTierOn(env)) return tiers;
  try {
    const [{ loadStationTokenIndex }, cts] = await Promise.all([import("./desired-area-stations-server"), import("./condition-tiers-server")]);
    const idx = await cts.withCondTiersTimeout(loadStationTokenIndex(sb), null, "withAreaSecondTier", cts.COND_TIERS_TIMEOUT_MS, env);
    if (!idx) return tiers;
    const second = areaSecondOf(tiers.area.raw, secondAreaTextsOf(tiers), tiers.area, idx, { customerOnly: tiers.second_rule === "customer_only", explicitTexts: explicitSecondAreaTextsOf(tiers) });
    // 2026-12-28 #2024 ③: 第三希望の場所（段3がある人だけ）
    const third = tiers.tiers.some((x) => x.rank === 3) ? areaThirdOf(explicitThirdAreaTextsOf(tiers), tiers.area, idx) : null;
    let out = withTierAreas(tiers, second, third);
    // サイトごとの表記（CONDITION_TIERS_SITES の時だけ）: 段ごとのエリアにも付ける
    const sitesMod = await import("./condition-tiers-sites");
    if (sitesMod.conditionTiersSitesOn(env)) {
      const sites = await sitesMod.sitesForAreas(sb, out.tiers.map((x) => x.area ?? { stations: [], wards: [] }), env);
      if (sites) out = { ...out, tiers: out.tiers.map((x, i) => (x.area && sites[i] ? { ...x, area: { ...x.area, sites: sites[i] } } : x)) };
    }
    return out;
  } catch (e) {
    console.warn("[area-second-tier] 付けられなかった（段のエリアなしで続ける）:", e instanceof Error ? e.message : e);
    return tiers;
  }
}
