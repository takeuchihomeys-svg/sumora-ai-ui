// app/lib/area-phrases-more.ts — エリアの言い方の足し分（2026-12-05 作業員D・AREA_PLAN_MORE_FORMS・既定 off）
//
// 竹内さん 12/05「行きやすい等は、条件欄にどこが範囲なのかを読み取って入れればよい（拡張を複雑にしない）」・C の正解の束（area-phrase-gold-1205）の残り11件と
//   竹内さんの答え Q1〜Q9（12/05 昼）:
//   Q1 電車N分＝乗り換え込みの所要 N分以内／Q2 地下鉄で N分＝地下鉄の線だけ／Q3 線付近＝線沿いと同じ／Q5 区・市辺り＝その中だけ／
//   Q7 徒歩1分＝80m／Q8 駅でない地名の起点＝一番近い駅／Q9 アクセスがいい＝行きやすい・「出来れば△△も」は第一に足す。
//   線沿いは大阪府内の駅だけ（12/02 の決め）。府の分からない駅（府の外の駅は区が引けない）は入れない。
//   区間（「南海本線(湊～高石)」「御堂筋線梅田～大国町までの間」「芦原橋、天王寺の間」）は、同じ線の上の2駅の間の駅（輪の線は短い方）。
// 純関数・DB 依存なし。area-phrases.readAreaPhrases が on の時だけ呼ぶ。
import { stationPoint, distanceKm, STATION_LINES, WARD_COORDS, normWard, linesInText, type LatLon } from "./osaka-geo";
import { transitData, transit } from "./transit-route";
import { prefOfStation, alongLineNames } from "./station-direct";
import type { AreaPhraseHit } from "./area-phrases";

export const WALK_KM_PER_MIN = 0.08; // Q7 徒歩1分＝80m
const nf = (s: string) => String(s ?? "").normalize("NFKC");

/**
 * 大阪府の駅か。区の表で府が分かる駅はそれで決める。分からない駅（区の表に無い駅が約220）は座標のおおよその線で決める:
 *   京都＝北緯34.885以上かつ東経135.67以上（大山崎・山崎・桂…。島本・樟葉は大阪）／兵庫＝東経135.40未満かつ北緯34.68以上（神戸・宝塚）／
 *   奈良＝東経135.70より東かつ北緯34.75未満。座標の無い駅は外さない
 */
export const inOsaka = (st: string): boolean => {
  const pref = prefOfStation(st);
  if (pref) return pref === "大阪府";
  const p = stationPoint(st);
  if (!p) return true;
  if (p.lat >= 34.885 && p.lon >= 135.67) return false;
  if (p.lon < 135.40 && p.lat >= 34.68) return false;
  if (p.lon > 135.70 && p.lat < 34.75) return false;
  return true;
};

/** 駅でない地名（Q8 一番近い駅を起点）。座標はおおよそ */
//   bases: 通りの両端に駅がある地名は両端の駅（オタロード＝日本橋〜恵美須町の間の通り・正解の束 ap25 の起点「日本橋（オタロード）」）
export const LANDMARKS: ReadonlyArray<{ re: RegExp; name: string; point: LatLon; bases?: string[] }> = [
  { re: /オタロード/, name: "オタロード", point: { lat: 34.6596, lon: 135.5058 }, bases: ["日本橋", "恵美須町"] },
  { re: /でんでんタウン|日本橋電気街/, name: "でんでんタウン", point: { lat: 34.6596, lon: 135.5058 }, bases: ["日本橋", "恵美須町"] },
  { re: /通天閣|新世界/, name: "新世界", point: { lat: 34.6525, lon: 135.5063 } },
  { re: /アメ(?:リカ)?村/, name: "アメリカ村", point: { lat: 34.6719, lon: 135.4986 } },
];

function nearestStation(p: LatLon): string | null {
  let best: { st: string; d: number } | null = null;
  for (const st of STATION_LINES.keys()) {
    const q = stationPoint(st);
    if (!q || q.approx) continue;
    const d = distanceKm(p, q);
    if (!best || d < best.d) best = { st, d };
  }
  return best?.st ?? null;
}

/** 起点から半径 km の内の駅（大阪府内） */
export function stationsWithinKmOf(points: LatLon[], km: number): string[] {
  const out: string[] = [];
  for (const st of STATION_LINES.keys()) {
    const p = stationPoint(st);
    if (p && !p.approx && points.some((q) => distanceKm(p, q) <= km + 1e-9) && inOsaka(st) && !out.includes(st)) out.push(st);
  }
  return out;
}

/** 同じ線の上の2駅の間の駅（両端を含む・輪の線は短い方）。共通の線が無ければ [] */
export function stationsBetweenOnLine(a: string, b: string, lineHint?: string[] | null): string[] {
  const d = transitData();
  const lines = lineHint?.length ? lineHint.filter((l) => d.lines[l]) : Object.keys(d.lines);
  let best: string[] | null = null;
  for (const line of lines) {
    const raw = d.lines[line];
    const loop = raw.length > 2 && raw[0] === raw[raw.length - 1];
    const seq = loop ? raw.slice(0, -1) : raw;
    const i = seq.indexOf(a), j = seq.indexOf(b);
    if (i < 0 || j < 0 || i === j) continue;
    let part: string[];
    if (!loop) part = i < j ? seq.slice(i, j + 1) : seq.slice(j, i + 1).reverse();
    else {
      const fwd: string[] = []; for (let k = i; ; k = (k + 1) % seq.length) { fwd.push(seq[k]); if (k === j) break; }
      const back: string[] = []; for (let k = i; ; k = (k - 1 + seq.length) % seq.length) { back.push(seq[k]); if (k === j) break; }
      part = fwd.length <= back.length ? fwd : back;
    }
    if (!best || part.length < best.length) best = part;
  }
  return best ?? [];
}

type KnownFn = (w: string) => string | null;
type BasesFn = (w: string) => string[];

/** 地下鉄の線の駅か（Q2） */
const isSubwayLine = (l: string) => /大阪市高速軌道|北大阪急行/.test(l);

/**
 * 足し分の言い方を読む。hits は今までに読めた物（重なる所は読まない）。
 *   known: 駅の名前の揺れを寄せる（area-phrases.knownStation）・basesOf: 起点（駅・ミナミ）
 */
export function readMoreAreaPhrases(text: string, hits: ReadonlyArray<AreaPhraseHit>, known: KnownFn, basesOf: BasesFn): AreaPhraseHit[] {
  const raw = nf(text);
  const out: AreaPhraseHit[] = [];
  const all = () => [...hits, ...out];
  const used = (i: number, len: number) => all().some((h) => { const j = raw.indexOf(h.phrase); return j >= 0 && i < j + h.phrase.length && i + len > j; });

  // Q2・Q1「地下鉄で梅田難波電車20分圏内」＝地下鉄の線だけで、乗り換え込み N 分の駅（起点は並んだ駅すべて）
  for (const m of raw.matchAll(/地下鉄\s*で\s*([^\s、,。]{2,16}?)\s*(?:まで|へ|に)?\s*(?:電車)?\s*(?:で)?\s*(?:約)?\s*(\d{1,2})\s*分\s*(?:圏内|以内|くらい|ぐらい|程度)?/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = splitStations(m[1], known);
    if (!bases.length) continue;
    const n = Number(m[2]);
    const st = new Set<string>(bases);
    for (const b of bases) {
      const r = transit().stationsWithin(b, n, { maxTransfers: 3 });
      for (const x of r?.stations ?? []) {
        const lines = STATION_LINES.get(x.station) ?? [];
        if (lines.some(isSubwayLine)) st.add(x.station);
      }
    }
    out.push({ kind: "ride_minutes", phrase: m[0], base: bases, stations: [...st].filter(inOsaka), wards: [], why: `${bases.join("・")}まで地下鉄で${n}分＝地下鉄の線の駅で乗り換え込み${n}分（竹内さんの答え Q1・Q2）` });
  }

  // 区間「南海本線(湊～高石)周辺」「御堂筋線梅田～大国町までの間」
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,12}?線)\s*[(（]?\s*([^\s、,・()（）～〜~-]{1,10}?)(?:駅)?\s*[～〜~-]\s*([^\s、,・()（）～〜~-]{1,10}?)(?=(?:駅)?\s*(?:まで|[)）]|の\s*(?:間|あいだ)|周辺|付近|辺り|あたり|沿い|沿線|[、,・\s]|$))(?:駅)?\s*(?:まで)?\s*[)）]?\s*(?:の\s*(?:間|あいだ))?(?:\s*(?:周辺|付近|辺り|あたり|沿い|沿線))?/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const a = known(m[2]), b = known(m[3]);
    const lines = linesInText(m[1]).flatMap((h) => h.lines);
    if (!a || !b || !lines.length) continue;
    const st = stationsBetweenOnLine(a, b, lines);
    if (!st.length) continue;
    out.push({ kind: "between", phrase: m[0], base: [a, b], stations: st.filter(inOsaka), wards: [], why: `${m[1]}の${a}〜${b}の区間の駅` });
  }

  // 「芦原橋、天王寺の間」（「と」の無い並び）＝同じ線の上の2駅の間
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,10}?)(?:駅)?\s*[、,・]\s*([^\s、,・/／()（）]{1,10}?)(?:駅)?\s*(?:の)?\s*(?:間|あいだ)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const a = known(m[1]), b = known(m[2]);
    if (!a || !b) continue;
    const st = stationsBetweenOnLine(a, b);
    if (!st.length) continue;
    out.push({ kind: "between", phrase: m[0], base: [a, b], stations: st.filter(inOsaka), wards: [], why: `${a}と${b}の間＝同じ線の上の2駅の間の駅` });
  }

  // Q3「学研都市線付近・周辺」＝線沿いと同じ（大阪府内の全駅）
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,14}?線)\s*(?:の)?\s*(?:付近|周辺|近辺|辺り|あたり)/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const d = transitData();
    // 2026-12-09 作業員D: 直通の相手の線は外す（LINE_ALONG_NO_THROUGH_RUN・station-direct.alongLineNames）
    const lines = alongLineNames(m[1], { contextText: raw }).filter((l) => d.lines[l]);
    const st = [...new Set(lines.flatMap((l) => d.lines[l]))].filter(inOsaka);
    if (!st.length) continue;
    out.push({ kind: "line", phrase: m[0], base: [], stations: st, wards: [], why: `${m[1]}付近＝線沿いと同じ（大阪府内のその線の全駅・竹内さんの答え Q3）` });
  }

  // Q7「ミナミから徒歩20分圏内」＝1分80m の半径の駅
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:から|まで)\s*(?:歩いて|徒歩)\s*(?:約)?\s*(\d{1,2})\s*分\s*(?:圏内|以内|くらい|ぐらい|程度)?/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const bases = basesOf(m[1]);
    const pts = bases.map((b) => stationPoint(b)).filter((p): p is NonNullable<typeof p> => !!p);
    if (!pts.length) continue;
    const km = +(Number(m[2]) * WALK_KM_PER_MIN).toFixed(2);
    out.push({ kind: "near", phrase: m[0], base: bases, stations: [...new Set([...bases, ...stationsWithinKmOf(pts, km)])], wards: [], why: `${m[1]}から徒歩${m[2]}分＝約${km}km（1分80m・竹内さんの答え Q7）の内の駅` });
  }

  // Q8「オタロードから約1km圏内」＝駅でない地名は一番近い駅を起点に、その駅から N km の内の駅（駅・ミナミも起点にできる）
  for (const m of raw.matchAll(/([^\s、,・/／()（）]{1,12}?)(?:駅)?\s*(?:から)\s*(?:約|半径)?\s*(\d{1,2}(?:\.\d)?)\s*(?:km|キロ)\s*(?:圏内|以内|くらい|ぐらい|程度)?/gi)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    let bases = basesOf(m[1]);
    let why = "";
    if (!bases.length) {
      const lm = LANDMARKS.find((l) => l.re.test(m[1]));
      const st = lm ? (lm.bases?.length ? lm.bases : [nearestStation(lm.point)].filter((x): x is string => !!x)) : [];
      if (st.length) { bases = st; why = `（${lm!.name}の起点の駅＝${st.join("・")}・竹内さんの答え Q8）`; }
    }
    const pts = bases.map((b) => stationPoint(b)).filter((p): p is NonNullable<typeof p> => !!p);
    if (!pts.length) continue;
    const km = Number(m[2]);
    out.push({ kind: "near", phrase: m[0], base: bases, stations: [...new Set([...bases, ...stationsWithinKmOf(pts, km)])], wards: [], why: `${m[1]}から${km}kmの内の駅${why}` });
  }

  // ⑦ の足し「港区から車で30分」（起点が区・市）＝区役所の座標から 1分0.4km の内に中心がある区・市
  for (const m of raw.matchAll(/((?:大阪市)?[^\s、,・/／()（）]{1,6}?[区市])\s*から\s*(?<!電)車\s*で?\s*(\d{1,2})\s*分/g)) {
    const i = m.index ?? 0;
    if (used(i, m[0].length)) continue;
    const ward = normWard(m[1]);
    const p = ward ? WARD_COORDS.get(ward) : null;
    if (!ward || !p) continue;
    const km = +(Number(m[2]) * 0.4).toFixed(1);
    const wards = [...WARD_COORDS].filter(([, q]) => distanceKm(p, q) <= km).map(([w]) => w);
    out.push({ kind: "car", phrase: m[0], base: [ward], stations: [], wards: [...new Set([ward, ...wards])], why: `${m[1]}から車で${m[2]}分＝約${km}km（1分0.4km）の内に中心がある区・市` });
  }
  return out;
}

/** 「梅田難波」「梅田・難波」のように並んだ駅を分ける（全部が駅に当たる時だけ） */
function splitStations(s: string, known: KnownFn): string[] {
  const parts = s.split(/[・、,とや]/).map((x) => x.replace(/駅$/, "").trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const k = known(p);
    if (k) { out.push(k); continue; }
    // 区切りの無い並び（「梅田難波」）: 前から一番長い駅の名前で切る
    let rest = p;
    while (rest) {
      let hit: string | null = null, len = 0;
      for (let L = Math.min(rest.length, 8); L >= 2; L--) { const k2 = known(rest.slice(0, L)); if (k2) { hit = k2; len = L; break; } }
      if (!hit) return [];
      out.push(hit); rest = rest.slice(len);
    }
  }
  return [...new Set(out)];
}

/**
 * 同じ名前で場所の違う駅（大阪メトロの今里と近鉄の今里は約1km離れた別の駅・路線図では1つの名前）。
 *   「今里駅周辺」の前後1駅に、近鉄側の隣（布施）を入れない（正解の束 ap12）。お客様が「近鉄今里」と書いた時は外さない。
 */
export const SPLIT_NAME_STATIONS: Readonly<Record<string, { lines: string[]; unless: RegExp; only?: RegExp }>> = {
  今里: { lines: ["近鉄大阪線", "近鉄難波・奈良線"], unless: /近鉄\s*今里/, only: /(?:地下鉄|メトロ|千日前線|今里筋線)\s*(?:の)?\s*今里/ },
};
/**
 * 2026-12-08 夕 作業員D（統括役・C の比べ dd2dab8f「鶴橋駅・玉造駅・今里駅・布施駅・今里駅周辺」で布施が落ちた）: 同じ名前の駅は両方の路線の前後1駅を取る
 *   （竹内さんの決め「同名駅は沿線ごとにすべて」KB 385fe891 と同じ向き）。近鉄の側の隣を外すのは、お客様が地下鉄の今里と書いた時だけ（only）。
 *   既定 on（AREA_SPLIT_NAME_BOTH=off で前の形＝近鉄の側の隣をいつも外す・正解の束 ap12）
 */
export function splitNameBothOn(env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {}): boolean {
  const g = (globalThis as { __switchStagedOn?: (n: string, e: Record<string, string | undefined>, d: { kind: "all" }) => boolean }).__switchStagedOn;
  if (g) return g("AREA_SPLIT_NAME_BOTH", env, { kind: "all" });
  return (env.AREA_SPLIT_NAME_BOTH ?? "").trim().toLowerCase() !== "off";
}
/** 周辺（前後1駅）の駅から、別の駅の側の隣だけの駅を外す */
export function dropSplitNeighbors(bases: ReadonlyArray<string>, stations: string[], text: string): string[] {
  const d = transitData();
  const drop = new Set<string>();
  for (const b of bases) {
    const sp = SPLIT_NAME_STATIONS[b];
    if (!sp || sp.unless.test(text)) continue;
    if (splitNameBothOn() && !(sp.only && sp.only.test(text))) continue;
    const nb = (lines: string[]) => new Set(lines.flatMap((l) => { const seq = d.lines[l] ?? []; const i = seq.indexOf(b); return i < 0 ? [] : [seq[i - 1], seq[i + 1]].filter((x): x is string => !!x); }));
    const splitN = nb(sp.lines);
    const otherN = nb(Object.keys(d.lines).filter((l) => !sp.lines.includes(l)));
    for (const s of splitN) if (!otherN.has(s)) drop.add(s);
  }
  return drop.size ? stations.filter((s) => !drop.has(s)) : stations;
}

/**
 * 区・市の駅（区の表の駅＋区の表に無い駅は一番近い区・市の中心が同じ物・4km 以内）。
 *   区の表に無い駅（長田・寝屋川市・香里園 等・約220駅）を区・市から引けるように（正解の束 ap19・条件欄に区を駅で書く時にも使う）
 */
export function stationsOfWardWide(ward: string, stationsOfWard: (w: string) => string[], wardOfStation: (s: string) => string | null): string[] {
  const out = new Set<string>(stationsOfWard(ward));
  if (!WARD_COORDS.has(ward)) return [...out];
  for (const st of STATION_LINES.keys()) {
    if (out.has(st) || wardOfStation(st)) continue;
    const p = stationPoint(st);
    if (!p || p.approx) continue;
    let best: { w: string; d: number } | null = null;
    for (const [w, q] of WARD_COORDS) { const dd = distanceKm(p, q); if (!best || dd < best.d) best = { w, d: dd }; }
    if (best && best.w === ward && best.d <= 4) out.add(st);
  }
  return [...out];
}
