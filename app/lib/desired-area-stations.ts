// app/lib/desired-area-stations.ts — 条件整理で desired_area を書く時、エリアを物件検索の駅の表（station_map）の token の列挙に直す（純関数・2026-12-08 作業員D）
//
// 竹内さんの依頼（12/08・物件検索の条件整理・最優先）: 客の desired_area が生の「大阪駅、御堂筋線（梅田乗り換えなし）の駅（15分前後まで）」のままで、
//   拡張が言い方を読み直してずれていた。「駅名をちゃんと入れれば防げる・物件検索のデータベースと連携・最善の形で」。
// 決まり:
//   - 読みの正本は area-want（customerAreaPlan＝通勤・乗り換えなし・分圏／parseAreaWant＝具体の駅・区）。新しく読みを作らない
//   - 書く駅名は必ず station_map の token と完全一致（拡張は完全一致で押す）。寄せ方は station-token-index.ts の1か所（osaka-geo の正式名に寄せて、
//     同じ駅の行が2つある時は確かな行＝confidence の高い行・hardcoded を採る。例 なんば(80)／難波(100) → 難波）
//   - 通勤型: plan の駅（分の短い順・AREA_PLAN_MAX_STATIONS まで）＋「〜も」で足した駅・区
//   - 具体の駅の列挙（「弁天町駅、森ノ宮駅」）: 駅と区だけの書き方の時だけ token にそろえる（路線・地名・広い範囲・方角・以外・読めない語が混ざる物は今は触らない）
//   - 駅と区（所在地）が混ざる結果は書かない（12/08 竹内さん訂正: 検索は所在地か駅のどちらか一方）
//   - 町の語（堀江・新町・島之内…・ミナミ）は 12/08 午後の竹内さんの決めで近くの駅に（AREA_TOWN_STATIONS・既定 off の間は今までどおり要確認の1行）
//   - お客様の「難波」は南海の難波と地下鉄のなんばの両方（STATION_TOGETHER・12/08 午後の竹内さんの決め）
//   - 表に無い・確かでない駅は desired_area に入れず、other_requests に「読めなかった駅: 〇〇」（拡張に推測の名前を渡さない）。駅が1つも残らなければ書き換えない
//   - 竹内さんの決め（12/08）: 元の言い方は other_requests の先頭に「エリアの元の言い方: <元の文>」を1行（同じ行が既にあれば足さない）。
//     履歴（property_condition_history）は書く口の recordConditionHistory が old→new を残す（直した後の updates を渡す）。新しい列は作らない
//   - 二度処理しない: 結果をもう一度通して同じ物になる形だけ書く（token の列挙は読み直しても同じ列挙）
//   - 駅の表（idx）が無い時（読めない・空）は書き換えない
// スイッチ DESIRED_AREA_STATIONS_STORE（既定 off・段階で読む・統括役が yuma→all で上げる）
import { customerAreaPlan, parseAreaWant } from "./area-want";
import { AREA_PLAN_MAX_STATIONS } from "./osaka-area-profile";
import { normStation } from "./osaka-geo";
import { stagedOnGlobal } from "./staged-global";
import { stationTokenOf, type StationTokenIndex } from "./station-token-index";
import { readAreaFromTo, readAreaRanges, readAreaWardRange, areaRangeFromToOn, type AreaRangeOpts } from "./area-range-from-to";
import { STATION_LINES, linesInText as linesInTextGeo } from "./osaka-geo";
import { rangeLineSecondOf, LINE_ANY_QUALIFIER_RE } from "./area-range-line-second";
import { areaTownPendingWords, unknownTownWords, withAreaTownPendingNote, replaceTownWordsWithStations, withoutAreaTownPendingNote } from "./area-town-words";

type Env = Record<string, string | undefined>;
export const DESIRED_AREA_STATIONS_SWITCH = "DESIRED_AREA_STATIONS_STORE";
export const AREA_ORIGINAL_NOTE_HEAD = "エリアの元の言い方: ";
export const AREA_UNREAD_NOTE_HEAD = "読めなかった駅: ";
export const desiredAreaStationsOn = (env?: Env) => stagedOnGlobal("DESIRED_AREA_STATIONS_STORE", env);
/** 竹内さんの決め（12/08 午後）: 町の語（堀江・新町…・ミナミ）は近くの駅で探す（area-town-words の AREA_TOWN_STATIONS）。既定 off・竹内さんに表を見せてから yuma */
export const areaTownStationsOn = (env?: Env) => stagedOnGlobal("AREA_TOWN_STATIONS", env);
/** 2026-12-08 夜 統括役の頼み: 町の表に無い「〇〇町（周辺）」も要確認の1行に載せる（area-town-words unknownTownWords・既定 off） */
export const areaTownUnknownPendingOn = (env?: Env) => stagedOnGlobal("AREA_TOWN_UNKNOWN_PENDING", env);
/** 竹内さんの決め（12/08 午後）: お客様の「難波」は地下鉄のなんばも含める＝南海の難波と地下鉄のなんばの両方の token を入れる（両方が確かな行の時だけ） */
const STATION_TOGETHER: Readonly<Record<string, readonly string[]>> = { 難波: ["なんば", "難波"], なんば: ["なんば", "難波"] };

export type AreaStations = { area: string; kind: "plan" | "concrete"; stations: string[]; wards: string[]; unread: string[] };
const wardName = (w: string) => w.replace(/^大阪市/, "");
const uniqPush = (xs: string[], v: string) => { const t = v.trim(); if (t && !xs.includes(t)) xs.push(t); };

function fromNames(kind: AreaStations["kind"], names: string[], wards: string[], idx: StationTokenIndex): AreaStations | null {
  const stations: string[] = [], unread: string[] = [], ws: string[] = [];
  for (const n of names) {
    const t = stationTokenOf(n, idx);
    if (!t) { uniqPush(unread, n); continue; }
    const tg = STATION_TOGETHER[t];
    if (tg && tg.every((x) => idx.exact.has(x))) for (const x of tg) uniqPush(stations, x); else uniqPush(stations, t);
  }
  for (const w of wards) uniqPush(ws, wardName(w));
  if (!stations.length && !ws.length) return null;
  return { area: [...stations, ...ws].join("・"), kind, stations, wards: ws, unread };
}

/** どの駅か1つに決まらない語（監査で見た物だけ・推測で足さない） */
const AMBIGUOUS_STATION_WORDS = new Set(["住之江"]);
/** 駅が付かない時だけ決まらない語（「大阪駅」は駅・「大阪」は街かもしれない） */
const AMBIGUOUS_BARE_WORDS = new Set(["大阪"]);
/** 具体の駅の書き方: 区切り（、・,〜 空白）ごとの語が全部、出した駅か読めなかった駅に当たるか */
function concreteCovers(raw: string, out: AreaStations, idx: StationTokenIndex): boolean {
  const rawPieces = raw.split(/[、・,，\s　〜～]+/).map((p) => p.trim()).filter(Boolean);
  // 監査（12/08 午後）: 「東高麗橋周辺、大阪」の「大阪」は大阪駅でなく大阪（の街）。駅の付かない「大阪」だけの区切りは駅か所在地か決まらない → 書かない
  if (rawPieces.some((p) => AMBIGUOUS_BARE_WORDS.has(p))) return false;
  const pieces = rawPieces.map((p) => p.replace(/駅$/, ""));
  // 監査: 「阪神尼崎」が JR の尼崎に寄る（会社の前置きを外すと別の駅になる）・「住之江」は住之江公園か住ノ江か決まらない → 書かない
  if (pieces.some((p) => (/^(阪神|阪急|京阪|近鉄|南海|大阪メトロ|メトロ|地下鉄)/.test(p) && !idx.exact.has(p)) || AMBIGUOUS_STATION_WORDS.has(p))) return false;
  return pieces.every((p) => {
    const tok = stationTokenOf(p, idx);
    if (tok && out.stations.includes(tok)) return true;
    return out.unread.some((u) => u === p || u.replace(/駅$/, "") === p);
  });
}

/**
 * 沿線区間（1つだけの書き方）: 「御堂筋線（中津〜本町）」「御堂筋沿線（中津〜本町）」「御堂筋線の中津から本町」「谷町線 天満橋〜天王寺」
 *   → 路線の並び（line_stations＝idx.lineOrder）で両端の間の駅を全部（両端を含む）。両端が同じ路線の並びに無い・路線が読めない時は null（推測しない）
 */
export function lineSectionStations(raw: string, idx: StationTokenIndex): string[] | null {
  if (!idx.lineOrder) return null;
  const s = raw.replace(/[（）()\s　]/g, "");
  const m = s.match(/^(.+?(?:線|沿線))(?:沿い)?の?([^〜～\-－]+?)駅?(?:〜|～|から|－|-)(.+?)駅?(?:まで)?(?:の駅|の間|間)?$/);
  if (!m) return null;
  const lineWord = m[1].replace(/沿線$/, "線");
  const lines = parseAreaWant(lineWord, null).lines.flatMap((l) => l.lines);
  const key = (x: string) => normStation(x) || x;
  const a = key(m[2]), b = key(m[3]);
  for (const ln of lines) {
    const order = idx.lineOrder[ln];
    if (!order) continue;
    const ia = order.findIndex((x) => key(x) === a), ib = order.findIndex((x) => key(x) === b);
    if (ia < 0 || ib < 0 || ia === ib) continue;
    return order.slice(Math.min(ia, ib), Math.max(ia, ib) + 1);
  }
  return null;
}

/** 竹内さんの決め（12/08 夕）: 「〇〇駅周辺」は隣の駅まで広げてよい。既定 off */
export const stationAroundAdjOn = (env?: Env) => stagedOnGlobal("STATION_AROUND_ADJ", env);
/** 「〇〇駅周辺」の区切り（駅の語＋まわりの言葉だけ・「方面」「沿い」「圏内」は広さが決まらないので入れない） */
const STATION_AROUND_RE = /^(.+?)駅?(周辺|付近|辺り|あたり|近辺|近く|界隈)$/;
/**
 * 駅＋周辺 → その駅と、路線の並び（line_stations＝idx.lineOrder）で前後1駅（どの路線でも）。純関数。
 *   並びの照らしは normStation の鍵（会社の前置き・難波／なんば を同じに見る）。隣の駅は表の確かな token に当たる物だけ。
 *   駅に当たらない「〇〇周辺」（町・地名・路線）が1つでもあれば null（書き換えない＝今までどおり）。並びに無い駅も null（狭めない）
 */
export function stationAroundStations(word: string, idx: StationTokenIndex): string[] | null {
  const m = word.trim().match(STATION_AROUND_RE);
  if (!m || !idx.lineOrder) return null;
  const base = m[1].trim();
  // 路線は駅でない・「堺市周辺」「和泉市周辺」は市（駅と書いた「高槻市駅周辺」だけ駅）。「本町」「南森町」の町は駅の表で決める
  if (!base || /線$/.test(base) || (/(区|市)$/.test(base) && !/駅(周辺|付近|辺り|あたり|近辺|近く|界隈)$/.test(word.trim()))) return null;
  if (AMBIGUOUS_STATION_WORDS.has(base) || AMBIGUOUS_BARE_WORDS.has(base)) return null;
  if (/^(阪神|阪急|京阪|近鉄|南海|大阪メトロ|メトロ|地下鉄)/.test(base) && !idx.exact.has(base)) return null;
  const tok = stationTokenOf(base, idx);
  if (!tok) return null;
  const key = (x: string) => normStation(x) || x, k = key(tok);
  const out: string[] = [tok], keys = new Set([k]);
  // 監査（12/08 夕）: 鍵で照らすと JR難波・大阪難波 も難波と同じに見え、別の駅の隣（今宮）が入る。同じ名前の別の駅（近鉄の今里＝表の今里は地下鉄）もある。
  //   路線ごとに「その token の表の路線（realpro_lines）にその路線がある」時だけ、その路線の前後を見る（隣の駅もその路線を持つ token だけ）
  const lineSet = (t: string) => new Set(idx.linesOf?.get(t) ?? []);
  const bases = [tok, ...(STATION_TOGETHER[tok] ?? []).filter((x) => x !== tok && idx.exact.has(x))];
  let onLine = false;
  for (const [line, order] of Object.entries(idx.lineOrder)) {
    // 12/08 夕（統括役・dd2dab8f）: 同じ名前の駅（地下鉄の今里と近鉄の今里）は、並びに同じ名前がある路線も見る（竹内さんの決め「同名駅は沿線ごとにすべて」KB 385fe891・
    //   area-phrases-more の AREA_SPLIT_NAME_BOTH と同じ向き）。JR難波・大阪難波 のように名前の違う駅は今までどおり入れない
    if (!bases.some((b) => lineSet(b).has(line) || order.includes(b))) continue;
    const i = order.findIndex((x) => key(x) === k);
    if (i < 0) continue;
    onLine = true;
    for (const j of [i - 1, i + 1]) {
      if (!order[j]) continue;
      const t = stationTokenOf(order[j], idx);
      // 同じ駅の別の名前は1つだけ。隣の token の表の路線にこの路線が無い（同じ名前の別の駅）・1つの駅として読めない名前（河内永和＝「河内」の地域に読まれる）は入れない
      if (!t || keys.has(key(t)) || !(lineSet(t).has(line) || order[j] === t)) continue;
      const w = parseAreaWant(t, null);
      if (w.stations.length !== 1 || w.lines.length || w.places.length || w.regions.length || w.unread.length || w.wards.length) continue;
      keys.add(key(t)); uniqPush(out, t);
    }
  }
  return onLine && out.length > 1 ? out : null;
}
/** 言い方の中の「〇〇駅周辺」の区切りを駅と隣の駅の列挙に（周辺の区切りが無い・1つでも読めない時は null） */
export function stationAroundText(raw: string, idx: StationTokenIndex): string | null {
  const parts = String(raw ?? "").split(/[・、,，\/／\s()（）]+/).map((p) => p.trim()).filter(Boolean);
  let hit = false;
  const out: string[] = [];
  for (const p of parts) {
    if (!STATION_AROUND_RE.test(p)) { out.push(p); continue; }
    const st = stationAroundStations(p, idx);
    if (!st) return null;
    hit = true;
    out.push(...st);
  }
  return hit ? out.join("、") : null;
}

/** 言い方・駅の列挙 → token の列挙（当たらない・表が無い時は null） */
export function desiredAreaStationsOf(desiredArea: string | null | undefined, idx: StationTokenIndex | null | undefined, env?: Env, rangeOpts: AreaRangeOpts = {}): AreaStations | null {
  const raw = String(desiredArea ?? "").trim();
  if (!raw || !idx || !idx.size) return null;
  let out: AreaStations | null = null;
  // 2026-12-12 作業員S（竹内さん 12/12・実物 b375bb14「梅田から堀江ぐらいまでならどこでも」・AREA_RANGE_FROM_TO 既定 off）:
  //   「AからBまで」「A〜B」は両端をつなぐ線の間の駅＋町の表の駅（竹内さんの答え 12/12 案A・area-range-from-to.ts）。言い方の読み（plan）より先
  //   範囲を並べた書き方（「江坂〜西田辺 野田阪神〜小路」・実物 cd0503c7）は全部。範囲の外の語（「、天王寺も」）は駅に直した列挙と一緒に
  //   同じ具体の駅の読み（区切りごとの確かめ）に通す。読めない語が残れば書かない（今までどおり）
  const ranges = areaRangeFromToOn(env) && !lineSectionStations(raw, idx) ? readAreaRanges(raw, 12, rangeOpts) : []; // 沿線区間（12/08）の書き方は今のまま
  if (ranges.length) {
    // 2026-12-12 作業員S2（AREA_RANGE_REST_NFKC 既定 off）: 範囲の言い方（phrase）は NFKC で読んだ字（全角の「～」→「~」）なので、元の字のままでは外せず
    //   「松屋町～南堀江」（f786388b）が範囲の外の語に残って書けなかった。字をそろえてから外す
    // 2026-12-12 作業員S2（竹内さんの答え 12/12「範囲が第一・沿線は第二」・AREA_RANGE_LINE_SECOND 既定 off）: 「御堂筋線が繋がってれば他の駅でも」の書き添えは
    //   第二（条件の段の area-second-tier が沿線の駅を作る）。希望エリアの欄は第一＝範囲の駅だけを書く（元の言い方は other_requests の先頭に残る）
    const lineSecond = rangeLineSecondOf(raw, rangeOpts, env);
    let rest = stagedOnGlobal("AREA_RANGE_REST_NFKC", env) || lineSecond ? raw.normalize("NFKC") : raw;
    for (const h of ranges) rest = rest.replace(h.phrase, "、");
    if (lineSecond) rest =rest.replace(LINE_ANY_QUALIFIER_RE, "、").replace(/[()（）]/g, "、").replace(/(?:^|[、\s])\s*(?:の)?\s*(?:間|あいだ)(?=[、\s]|$)/g, "、");
    rest = rest.replace(/(?:なら|であれば|でしたら)?\s*(?:どこでも|どこでもいい|どこでも良い|どこでも大丈夫|OK|ok|可)(?:です)?/g, "、").replace(/^[、,，・\s　。]+|[、,，・\s　。]+$/g, "");
    const names: string[] = [];
    for (const h of ranges) for (const s of h.stations) uniqPush(names, s);
    if (!rest) out = fromNames("concrete", names, [], idx);
    else return desiredAreaStationsOf(`${names.map((n) => (n === "大阪" ? "大阪駅" : n)).join("、")}、${rest}`, idx, { ...(env ?? process.env), AREA_RANGE_FROM_TO: "off" });
  }
  const plan = ranges.length ? null : customerAreaPlan(raw, null, env);
  if (ranges.length) {
    /* 上で読んだ */
  } else if (plan) {
    const names = plan.stations.map((s) => s.station).slice(0, AREA_PLAN_MAX_STATIONS);
    for (const s of plan.extra?.stations ?? []) names.push(s);
    out = fromNames("plan", names, plan.extra?.wards ?? [], idx);
  } else if (lineSectionStations(raw, idx)) {
    // 沿線区間（統括役の頼み 12/08・line_stations の並びで両端の間の駅を全部）
    out = fromNames("concrete", lineSectionStations(raw, idx)!, [], idx);
  } else {
    // 竹内さんの決め（12/08 午後）: 町の語は近くの駅に置き換えてから、同じ具体の駅の読み（区切りごとに必ず当たるかの確かめ）に通す。
    //   区が混ざる・読めない区切りがある時は下の確かめで null（書き換えない＝今までどおり要確認の1行）
    const town = areaTownStationsOn(env) ? replaceTownWordsWithStations(raw) : null;
    if (town) return desiredAreaStationsOf(town.text, idx, { ...(env ?? process.env), AREA_TOWN_STATIONS: "off" });
    // 竹内さんの決め（12/08 夕）: 「〇〇駅周辺」は隣の駅まで広げてよい（line_stations の前後1駅・STATION_AROUND_ADJ 既定 off）。
    //   広げた後は同じ具体の駅の読み（区切りごとの確かめ・区の混ざり・二度処理）に通す
    const around = stationAroundAdjOn(env) ? stationAroundText(raw, idx) : null;
    if (around) return desiredAreaStationsOf(around, idx, { ...(env ?? process.env), AREA_TOWN_STATIONS: "off", STATION_AROUND_ADJ: "off" });
    // 竹内さん（12/08）: 「〇〇周辺／付近／あたり／近く」はまわりの駅で探す（どの駅を入れるかは元の言い方の一覧から決める・推測で広げない）。
    //   具体の駅に寄せると「なんば周辺」が「なんば」1駅に狭まるので、決まるまで書き換えない
    if (/(周辺|付近|辺り|あたり|近辺|近く|界隈|エリア|方面|沿い|沿線|圏内|以内)/.test(raw)) return null;
    const w = parseAreaWant(raw, null);
    const pure = w.stations.length > 0 && !w.lines.length && !w.places.length && !w.regions.length && !w.directions.length
      && !w.unread.length && !w.exclude.stations.length && !w.exclude.wards.length && !w.anchors.length && !(w.rideLines ?? []).length && w.taxiKm == null;
    // お客様が書いた語が表の token と完全一致ならその語のまま（大阪梅田＝阪急の駅を梅田に寄せない）・違えば正式名から寄せる
    if (pure) out = fromNames("concrete", w.stations.map((s) => { const wd = String(s.word ?? "").trim().replace(/駅$/, ""); return idx.exact.has(wd) ? wd : s.station; }), w.wards, idx);
    // 全件監査（12/08・実物402件を目で読んだ）で、読みが黙って駅を落とす物があった（「蒲生4丁目、鴫野、京橋」→鴫野・京橋／「JR難波…なんば」→なんばが消える／
    //   「梅田、新大阪まで車で10分ほどで行ける距離」→梅田・新大阪／「大阪堺市宿院駅」→大阪・堺市）。
    //   元の文の区切りごとの語が、出した駅か読めなかった駅のどれかに必ず当たる時だけ書く（狭めない・誤った駅を足さない）
    if (out && !concreteCovers(raw, out, idx)) out = null;
  }
  // 駅名に「・」がある駅（鳴尾・武庫川女子大前 等）は「・」の列挙で割れるので書かない
  if (out && out.stations.some((s) => s.includes("・"))) return null;
  if (!out || !out.stations.length) return null;
  // 竹内さん（12/08 訂正）: 物件検索は所在地か駅のどちらか一方でしか探せない。拡張は駅と区が混ざると区で探し駅を落とす（popup.js の defaultMode）。
  //   駅と区が混ざる結果は書かない（どちらで探すかは人が決める・統括役が竹内さんに確かめる）
  if (out.wards.length) return null;
  // 二度処理しない形だけ書く（もう一度通しても同じ列挙・読めない駅が出ない）
  if (customerAreaPlan(out.area, null, env)) return null;
  const again = parseAreaWant(out.area, null);
  if (again.unread.length || again.lines.length || again.places.length || again.regions.length) return null;
  return out;
}

/** other_requests の先頭に1行（同じ行が既にあれば足さない） */
function withHeadLine(otherRequests: string | null | undefined, line: string): string {
  const cur = String(otherRequests ?? "");
  if (cur.split(/\r?\n/).some((l) => l.trim() === line)) return cur;
  return cur.trim() ? `${line}\n${cur}` : line;
}
export const withAreaOriginalNote = (otherRequests: string | null | undefined, original: string) => withHeadLine(otherRequests, `${AREA_ORIGINAL_NOTE_HEAD}${original.trim()}`);

export type AreaStoreResult<T extends Record<string, unknown>> = { updates: T; changed: boolean; from: string | null; to: string | null; unread: string[]; kind: AreaStations["kind"] | "town_pending" | null };
/**
 * 書く直前の updates（property_customers の列）に当てる。desired_area を token の列挙にし、other_requests に元の言い方（と読めなかった駅）を足す。
 * current は今の行（other_requests を引き継ぐため・updates に other_requests があればそちらが先）。スイッチ off・当たらない・同じ物の時は同じ物を返す
 */
export function storeDesiredAreaStations<T extends Record<string, unknown>>(updates: T, current: { other_requests?: unknown } | null | undefined, idx: StationTokenIndex | null | undefined, env?: Env): AreaStoreResult<T> {
  const same: AreaStoreResult<T> = { updates, changed: false, from: null, to: null, unread: [], kind: null };
  if (!updates || typeof updates.desired_area !== "string" || !desiredAreaStationsOn(env)) return same;
  const from = updates.desired_area.trim();
  const baseOther = "other_requests" in updates ? (updates.other_requests as string | null | undefined) : (current?.other_requests as string | null | undefined);
  // 2026-12-12 作業員S（竹内さんの答え Q3）: 区・市が両端の範囲は駅に直さず地域（区）で探す＝両区の全域（area_mode＝ward）。範囲の外に語が残る時は触らない
  if (areaRangeFromToOn(env)) {
    const wr = readAreaWardRange(from);
    const rest = wr ? from.replace(wr.phrase, "").replace(/(?:なら|であれば|でしたら)?\s*(?:どこでも|どこでもいい|どこでも良い|どこでも大丈夫|OK|ok|可)(?:です)?/g, "").replace(/[、,，・\s　。]/g, "") : "x";
    if (wr && !rest) {
      const area = wr.display.join("・");
      if (area === from) return same;
      const note = updates.desired_area_note ? {} : { desired_area_note: from };
      return { updates: { ...updates, desired_area: area, other_requests: withAreaOriginalNote(baseOther, from), area_mode: "ward", ...note }, changed: true, from, to: area, unread: [], kind: "concrete" };
    }
  }
  // 竹内さんの答え Q1: 線が複数の範囲は会話の線（通勤先の駅の線・その他の要望に書いた線）を先に。決まらなければ駅の少ない1本
  const cur = (current ?? {}) as { commute_station?: unknown; other_requests?: unknown };
  const commute = String((updates as Record<string, unknown>).commute_station ?? cur.commute_station ?? "");
  const contextLines = [
    ...commute.split(/[、,，・\s]+/).flatMap((w) => STATION_LINES.get(normStation(w.replace(/駅$/, ""))) ?? []),
    ...linesInTextGeo(String(baseOther ?? "")).flatMap((l) => l.lines),
  ];
  const r = desiredAreaStationsOf(from, idx, env, { contextLines });
  if (!r || r.area === from) {
    // 町か駅か決め待ちの語（堀江・新町 等）は desired_area を書き換えず、other_requests に要確認の1行だけ（統括役の頼み 12/08）
    const known = areaTownPendingWords(from);
    const unknown = idx && idx.size && areaTownUnknownPendingOn(env) ? unknownTownWords(from, (w) => !!stationTokenOf(w, idx)).filter((w) => !known.includes(w)) : [];
    const words = [...known, ...unknown];
    const noted = withAreaTownPendingNote(baseOther, words);
    if (!words.length || noted === String(baseOther ?? "")) return same;
    return { updates: { ...updates, other_requests: noted }, changed: true, from, to: from, unread: [], kind: "town_pending" };
  }
  // 町の語を駅にできた時は要確認の1行は要らない（12/08 午後の竹内さんの決め）
  let other = withAreaOriginalNote(withoutAreaTownPendingNote(baseOther), from);
  if (r.unread.length) {
    // 読めなかった駅は元の言い方の次の行（先頭は元の言い方のまま）
    const lines = other.split("\n"), line = `${AREA_UNREAD_NOTE_HEAD}${r.unread.join("・")}`;
    if (!lines.some((l) => l.trim() === line)) other = [lines[0], line, ...lines.slice(1)].join("\n");
  }
  // 駅だけの列挙は駅で探す印（area_mode＝station・古い ward のままだと駅の列に区の検索の印が付く・area-note-fresh の注意）。区が混ざる時は触らない
  const mode = r.wards.length ? {} : { area_mode: "station" };
  // 2026-12-12 作業員S（AREA_RANGE_FROM_TO）: 範囲の言い方はスタッフが見る desired_area_note にも元の言い方（書く口が別の意味を入れていなければ）
  const note = areaRangeFromToOn(env) && !updates.desired_area_note && readAreaFromTo(from) ? { desired_area_note: from } : {};
  return { updates: { ...updates, desired_area: r.area, other_requests: other, ...mode, ...note }, changed: true, from, to: r.area, unread: r.unread, kind: r.kind };
}

/** ログの1行（書く口ごと・会話や客の名前は入れない） */
export function areaStoreLog(writer: string, r: AreaStoreResult<Record<string, unknown>>): string {
  return JSON.stringify({ tag: "condition:desired-area-stations", writer, kind: r.kind, n: r.to ? r.to.split("・").length : 0, unread: r.unread.length, fromLen: r.from?.length ?? 0 });
}
