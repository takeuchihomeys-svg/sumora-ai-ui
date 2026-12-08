// app/lib/station-direct.ts — 行き先の駅まで乗り換え無し（1本）で通える駅の一覧（作業員L 2代目・2026-12-02・統括役の頼み・純関数・LLM なし・DB なし）
//   竹内さんの頼み（12/02）: お客様の「京橋行きやすいエリア」を、京橋まで1本で通える駅に正しく分解して、物件出しの検索に入れたい（今は「京橋」「東淀川」だけ）。
//   竹内さんの答え（12/02 昼）: 「京橋に行きやすい（乗り換え無し）」は電車15分まで＝10/02 の決定 ⑯（osaka-area-profile.RELATIVE_AREA_RULE.softMinutes）と同じ。
//   駅の集まりと分は 10/02 の reachMap と同じ1つの計算（app/lib/direct-reach.ts）。ここはその上に「線ごとの行」を足すだけ（拡張・検索に渡す形）。
//   データは今あるサーバーの路線の表（transit-route の transitData＝拡張の osaka-transit.js と同じ元）。新しく辞書は持たない。
//   条件の形は作業員D の app/lib/condition-tiers.ts（AreaAnchor・AreaStation）に合わせる（D の型ができたら import に替える）。
//   決まり:
//     - 1本＝同じ路線か、同じ直通の運転（例 JR神戸線⇔東西線⇔学研都市線）に乗ったまま着く。駅のまとまり（梅田＝大阪・西梅田・北新地 等）のどれに着いてもよい
//       （出発の駅で歩いて乗る形＝例 長堀橋→心斎橋 も 10/02 と同じく乗り換えに数えない）
//     - minutes＝乗っている時間の目安（時刻表ではない・物件から駅までの徒歩は含まない）
//     - 同じ駅が複数の線で1本の時は、線ごとに別の行（その線での分）。上限を超える線の行は出さない
//     - 府県は駅の区・市（osaka-geo.wardOfStation）から。分からない駅（null）は府県で絞っても残す
import { transitData, stationsWithin as stationsWithinRoute } from "./transit-route";
import { wardOfStation, linesInText, STATION_LINES, stationPoint, insideLoop } from "./osaka-geo";
import { shortLineName, type TransitData } from "./transit-core";
import { RELATIVE_AREA_RULE } from "./osaka-area-profile";
import { directReach } from "./direct-reach";
import { stagedOnGlobal } from "./staged-global";

/** D の condition-tiers.ts と同じ形（D の型ができたらそちらを import する） */
export type AreaAnchor = { station: string; mode: "direct" | "near"; maxMinutes?: number | null };
export type AreaStation = { station: string; line: string; minutes: number | null; transfers: 0 | 1; /** 乗る経路（直通の運転の名前・路線の名前） */ via?: string; /** 府県（分からなければ null） */ pref?: string | null; /** 起点から何駅目か（駅の数で選んだ時だけ） */ stops?: number };

/** 「通いやすい」の乗っている時間の上限の既定＝竹内さんの決定（10/02 ⑯・12/02 昼にも同じと確かめた）。1か所（RELATIVE_AREA_RULE）から読む */
export const directMaxMinutesDefault = (): number => RELATIVE_AREA_RULE.softMinutes;
const NO_LIMIT = 24 * 60;

const HYOGO = /^(神戸市|尼崎市|西宮市|伊丹市|宝塚市|川西市|芦屋市|三田市|明石市|加古川市|姫路市|猪名川町)/;
const KYOTO = /^(京都市|八幡市|長岡京市|向日市|宇治市|城陽市|京田辺市|木津川市|大山崎町)/;
const NARA = /^(奈良市|生駒市|大和郡山市|天理市|橿原市|香芝市|王寺町|斑鳩町)/;
/** 駅の府県（区・市から・分からなければ null） */
export function prefOfStation(station: string): string | null {
  const w = wardOfStation(station);
  if (!w) return null;
  if (HYOGO.test(w)) return "兵庫県";
  if (KYOTO.test(w)) return "京都府";
  if (NARA.test(w)) return "奈良県";
  return "大阪府";
}

type Route = { name: string; stations: string[]; lines: string[]; hops: number[] };
/** 路線と直通の運転を、同じ形（駅の並び・区間ごとの元の路線・区間ごとの分）にそろえる */
export function routesOf(d: TransitData): Route[] {
  return [
    ...Object.entries(d.lines).map(([name, st]) => ({ name, stations: st, lines: st.slice(1).map(() => name), hops: d.hops[name] ?? st.slice(1).map(() => 2.5) })),
    ...d.services.map((s) => ({ name: s.name, stations: s.stations, lines: s.lines, hops: s.hops })),
  ];
}
/** その駅が並びの i 番目にある時の元の路線（着く区間の路線・先頭は出る区間の路線） */
const lineAt = (r: Route, i: number) => r.lines[Math.max(0, i - 1)] ?? r.lines[0] ?? r.name;
/** 画面と検索に出す線の名前（shortLineName の会社名の重なりを直す: 京阪京阪線→京阪本線・南海南海本線→南海本線） */
export const displayLine = (line: string) => shortLineName(line).replace(/^京阪京阪線$/, "京阪本線").replace(/^南海南海本線$/, "南海本線");

/** まとまりの駅を通る経路で、駅 → 線 → 分（その線に乗ったままの分・環状線は短い向き） */
function lineMinutes(d: TransitData, members: ReadonlySet<string>): Map<string, Map<string, { minutes: number; via: string }>> {
  const out = new Map<string, Map<string, { minutes: number; via: string }>>();
  for (const r of routesOf(d)) {
    const at = r.stations.map((s, i) => (members.has(s) ? i : -1)).filter((i) => i >= 0);
    if (!at.length) continue;
    const cum = [0]; for (const h of r.hops) cum.push(cum[cum.length - 1] + h);
    const loop = r.stations.length > 2 && r.stations[0] === r.stations[r.stations.length - 1];
    const L = cum[cum.length - 1];
    for (let i = 0; i < r.stations.length; i++) {
      const s = r.stations[i];
      if (members.has(s)) continue;
      const minutes = Math.min(...at.map((j) => { const x = Math.abs(cum[i] - cum[j]); return loop ? Math.min(x, L - x) : x; }));
      const line = displayLine(lineAt(r, i));
      const byLine = out.get(s) ?? new Map<string, { minutes: number; via: string }>();
      const cur = byLine.get(line);
      if (!cur || cur.minutes > minutes) byLine.set(line, { minutes, via: r.name });
      out.set(s, byLine);
    }
  }
  return out;
}

/**
 * 行き先の駅（駅のまとまりごと）まで乗り換え無しで行ける駅（純関数）。
 *   上限: anchor.maxMinutes → opts.maxMinutes → 竹内さんの決定（15分）の順。null は上限なし。
 *   駅の集まりは 10/02 の reachMap(行き先, 上限, 0) と同じ（direct-reach）。opts.prefs で府県を絞る（分からない駅は残す）。知らない行き先は []。
 */
export type DirectOpts = { maxMinutes?: number | null; /** ⑧ 駅の数の上限（前後 N 駅・乗り換え無し）。maxMinutes を書いた時は両方を満たす物 */ maxStops?: number | null; prefs?: readonly string[]; data?: TransitData };
export function stationsDirectTo(anchor: AreaAnchor, opts: DirectOpts = {}): AreaStation[] {
  // ⑧ 駅の数で数える時（分は anchor か opts に書いた時だけ絞る＝既定の15分は使わない）
  if (opts.maxStops != null) {
    const rows = stationsWithinStops(anchor.station, opts.maxStops, { prefs: opts.prefs, data: opts.data });
    const mm = anchor.maxMinutes != null ? anchor.maxMinutes : opts.maxMinutes;
    return mm == null ? rows : rows.filter((x) => (x.minutes ?? 0) <= mm);
  }
  // ⑤ 地名（ミナミ＝なんば・心斎橋）は両方の駅から
  const starts = anchorStationsOf(anchor.station);
  if (starts.length > 1) return mergeRows(starts.map((st) => directCore({ ...anchor, station: st }, opts)), new Set(starts.flatMap(groupMembers)));
  return directCore({ ...anchor, station: starts[0] }, opts);
}
function directCore(anchor: AreaAnchor, opts: DirectOpts): AreaStation[] {
  const max = anchor.maxMinutes !== undefined && anchor.maxMinutes !== null ? anchor.maxMinutes : opts.maxMinutes === undefined ? directMaxMinutesDefault() : opts.maxMinutes;
  const lim = max === null ? NO_LIMIT : max;
  const { rows, members } = directReach(anchor.station, lim);
  if (!rows.length) return [];
  const memberSet = new Set(members);
  const byLine = lineMinutes(opts.data ?? transitData(), memberSet);
  const out: AreaStation[] = [];
  for (const w of rows) {
    if (memberSet.has(w.station)) continue;
    const pref = prefOfStation(w.station);
    const lines = [...(byLine.get(w.station) ?? new Map()).entries()].filter(([, v]) => Math.round(v.minutes) <= lim);
    if (lines.length) for (const [line, v] of lines) out.push({ station: w.station, line, minutes: Math.round(v.minutes), transfers: 0, via: v.via, pref });
    // 経路の並びに無い（出発の駅で歩いて乗る 等）か、線ごとの分が上限をわずかに超える時は、10/02 の計算の乗り方と分で1行
    else out.push({ station: w.station, line: displayLine(w.lines[0] ?? ""), minutes: w.minutes, transfers: 0, via: w.lines.join("⇔"), pref });
  }
  const f = opts.prefs?.length ? out.filter((x) => x.pref == null || opts.prefs!.includes(x.pref)) : out;
  return f.sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0) || a.line.localeCompare(b.line) || a.station.localeCompare(b.station));
}
/** 行き先に通る線の名前（試験と画面の確かめ用） */
export function linesThrough(anchor: AreaAnchor, opts: { data?: TransitData } = {}): string[] {
  return [...new Set(stationsDirectTo(anchor, { ...opts, maxMinutes: null }).map((x) => x.line))].sort();
}

// ───────────── 2026-12-02 作業員L 2代目（竹内さんの決め 12/02 昼・memory 29・30）: 言い方ごとの選び肢 ─────────────
/** ⑤ 地名の起点（駅のまとまりとして扱う）。「ミナミ」＝なんば・心斎橋の両方／「キタ」＝梅田のまとまり（大阪・梅田・東梅田・西梅田・北新地・竹内さん 12/02 昼） */
export const PLACE_ANCHORS: Readonly<Record<string, readonly string[]>> = { ミナミ: ["なんば", "心斎橋"], キタ: ["梅田"] };
/** 起点の駅（地名なら両方の駅・駅ならその駅） */
export const anchorStationsOf = (name: string): string[] => [...(PLACE_ANCHORS[String(name ?? "").trim()] ?? [name])];
/** 複数の起点の行をまとめる（駅×線ごとに短い方・起点の駅そのものは外す） */
function mergeRows(lists: AreaStation[][], drop: ReadonlySet<string>): AreaStation[] {
  const m = new Map<string, AreaStation>();
  for (const l of lists) for (const x of l) {
    if (drop.has(x.station)) continue;
    const k = `${x.station}|${x.line}`, c = m.get(k);
    if (!c || (c.minutes ?? Infinity) > (x.minutes ?? Infinity) || ((x.stops ?? Infinity) < (c.stops ?? Infinity))) m.set(k, x);
  }
  return [...m.values()].sort((a, b) => (a.stops ?? 0) - (b.stops ?? 0) || (a.minutes ?? 0) - (b.minutes ?? 0) || a.line.localeCompare(b.line) || a.station.localeCompare(b.station));
}
const groupMembers = (st: string): string[] => directReach(st, 0).members;

/** ① 「〇〇まで電車1本」＝乗り換え無しなら時間は問わない（竹内さんの決め 12/02 昼・「行きやすい」の15分とは別の言い方）＝stationsDirectTo(…, { maxMinutes: null }) */
export function stationsOneRide(station: string, opts: { prefs?: readonly string[] } = {}): AreaStation[] {
  return stationsDirectTo({ station, mode: "direct", maxMinutes: null }, { ...opts, maxMinutes: null });
}

/**
 * ②⑧ 乗り換え無しで前後 maxStops 駅（駅の数で数える・各駅に止まる路線の並びで数える＝急行の直通は使わない・環状線は輪で数える）。
 *   ② 「辺り・付近・周辺」＝前後1駅（拡張の「広げて検索」・area-want.adjacentStations と同じ幅）／⑧ 「〇〇から3駅以内」＝前後3駅。
 *   起点が駅のまとまり（梅田＝大阪・西梅田・北新地…）なら、まとまりのどの駅から数えてもよい。地名（ミナミ）は両方の駅から。
 */
export function stationsWithinStops(anchor: string, maxStops: number, opts: { prefs?: readonly string[]; data?: TransitData } = {}): AreaStation[] {
  const d = opts.data ?? transitData();
  const starts = anchorStationsOf(anchor).flatMap(groupMembers);
  const startSet = new Set(starts);
  const out: AreaStation[] = [];
  for (const [line, st] of Object.entries(d.lines)) {
    const loop = st.length > 2 && st[0] === st[st.length - 1];
    const seq = loop ? st.slice(0, -1) : st;
    const at = seq.map((s, i) => (startSet.has(s) ? i : -1)).filter((i) => i >= 0);
    if (!at.length) continue;
    const hops = d.hops[line] ?? [];
    const cum = [0]; for (const h of hops) cum.push(cum[cum.length - 1] + h);
    const L = cum[cum.length - 1];
    for (let i = 0; i < seq.length; i++) {
      if (startSet.has(seq[i])) continue;
      let best: { stops: number; minutes: number } | null = null;
      for (const j of at) {
        const raw = Math.abs(i - j), stops = loop ? Math.min(raw, seq.length - raw) : raw;
        const mRaw = Math.abs(cum[i] - cum[j]), minutes = loop ? Math.min(mRaw, L - mRaw) : mRaw;
        if (!best || stops < best.stops) best = { stops, minutes };
      }
      if (best && best.stops <= maxStops) out.push({ station: seq[i], line: displayLine(line), minutes: Math.round(best.minutes), transfers: 0, via: line, pref: prefOfStation(seq[i]), stops: best.stops });
    }
  }
  const f = opts.prefs?.length ? out.filter((x) => x.pref == null || opts.prefs!.includes(x.pref)) : out;
  return mergeRows([f], startSet);
}
/** ② 「〇〇辺り・付近・周辺」＝前後1駅 */
export const stationsAround = (anchor: string, opts: { prefs?: readonly string[] } = {}) => stationsWithinStops(anchor, 1, opts);

/**
 * ③ 「〇〇線沿い」＝その線の駅を全部（既定は大阪府内・分からない駅は残す）。線の名前は osaka-geo.linesInText と同じ読み（「御堂筋線」「京阪」「JR東西線」…）。
 *   読めない名前は []。会社名だけ（「京阪」）は、その会社の線を全部。
 */
export function stationsAlongLine(name: string, opts: { prefs?: readonly string[]; data?: TransitData; noThroughRun?: boolean; contextText?: string | null } = { prefs: ["大阪府"] }): AreaStation[] {
  const d = opts.data ?? transitData();
  const lines = [...new Set([...(d.lines[name] ? [name] : []), ...alongLineNames(String(name ?? ""), { noThroughRun: opts.noThroughRun, contextText: opts.contextText })])].filter((l) => d.lines[l]);
  const out: AreaStation[] = [];
  for (const line of lines) for (const s of new Set(d.lines[line])) out.push({ station: s, line: displayLine(line), minutes: null, transfers: 0, via: line, pref: prefOfStation(s) });
  const prefs = opts.prefs ?? ["大阪府"];
  const f = prefs.length ? out.filter((x) => x.pref == null || prefs.includes(x.pref)) : out;
  return mergeRows([f], new Set());
}
/**
 * 2026-12-09 作業員D（竹内さんの決め 12/09・LINE_ALONG_NO_THROUGH_RUN 既定 off）: 「〇〇線沿線」はその線の全駅のまま（12/02）。
 *   ただし直通で乗り入れている別の線の駅は入れない。osaka-geo の線の読みは「学研都市線・片町線」を片町線＋JR東西線、
 *   「御堂筋線」を御堂筋線＋北大阪急行に読む（線の照らし合わせのため）ので、沿線を駅に広げる所だけここで直通の相手を外す。
 *   お客様が別の線も書いていれば（「学研都市線沿線か東西線沿線」）その語は別に読まれるので両方入る。
 *   実物: 51bdf318「学研都市線沿線」の第一の段に北新地・加島 等の JR東西線の駅が混ざっていた。
 */
export const THROUGH_RUN_PARTNERS: Readonly<Record<string, readonly string[]>> = {
  片町線: ["JR東西線"],
  // 竹内さんの決め（12/09 その2）: 「御堂筋線沿線」でも北大阪急行（千里中央・桃山台・緑地公園・箕面萱野・箕面船場阪大前）は外す。
  //   ただし江坂より北で探してほしい手がかりがある時は北大阪急行の駅でも探す（THROUGH_RUN_KEEP_HINT）
  大阪市高速軌道御堂筋線: ["北大阪急行南北線"],
};
/**
 * 直通の相手の線を残す手がかり（竹内さんの決め 12/09 その2）。お客様の言葉にあれば、その相手の線の駅でも探す。
 *   決め打ちではなく、同じ手がかりを希望エリアの読みの行（search-mode-area-reading）にも書いてブレインに渡す。
 */
export const THROUGH_RUN_KEEP_HINT: Readonly<Record<string, RegExp>> = {
  北大阪急行南北線: /江坂(?:駅)?(?:より|から)?(?:も)?(?:北|以北|の北|北側|北の方|上)|北大阪急行|北急|千里中央|桃山台|緑地公園|箕面萱野|箕面船場|千里(?:の方|方面|のほう)/,
};
/** 直通の相手を残す手がかり（あれば最初に当たった語・無ければ null） */
export function throughRunKeepHint(partner: string, text: string | null | undefined): string | null {
  const re = THROUGH_RUN_KEEP_HINT[partner];
  const m = re ? String(text ?? "").normalize("NFKC").match(re) : null;
  return m ? m[0] : null;
}
export const lineAlongNoThroughRunOn = (env?: Record<string, string | undefined>) => stagedOnGlobal("LINE_ALONG_NO_THROUGH_RUN", env);
/** 沿線の語から線の名前（noThroughRun の時は、同じ語で読んだ線の直通の相手を外す・語がその相手の名前を自分で書いていれば残す） */
export function alongLineNames(word: string, opts: { noThroughRun?: boolean; contextText?: string | null } = {}): string[] {
  const on = opts.noThroughRun ?? lineAlongNoThroughRunOn();
  const out: string[] = [];
  for (const h of linesInText(word)) {
    // contextText（お客様の希望エリアの文全体）に手がかりがある相手は残す（「御堂筋線で江坂より北」）
    const partners = on ? new Set(h.lines.flatMap((l) => THROUGH_RUN_PARTNERS[l] ?? []).filter((p) => !throughRunKeepHint(p, opts.contextText ?? word))) : new Set<string>();
    out.push(...h.lines.filter((l) => !partners.has(l)));
  }
  return [...new Set(out)];
}
/**
 * 希望エリアの読みの行（search-mode-area-reading）に添える直通の線の扱い（竹内さんの決め 12/09 その2・決め打ちにせずブレインに渡す）。
 *   例:「御堂筋線は直通の北大阪急行の駅を入れない（竹内さんの決め 12/09）」「…手がかり「千里中央」があるので北大阪急行の駅でも探す」
 *   会話にだけ手がかりがある時は、駅の広げ方は変えずに「会話で決める」と添える。スイッチ off・直通の線が無ければ null
 */
export function throughRunNote(desiredArea: string | null | undefined, customerTexts: ReadonlyArray<string> = [], opts: { on?: boolean } = {}): string | null {
  if (!(opts.on ?? lineAlongNoThroughRunOn())) return null;
  const raw = String(desiredArea ?? "");
  const notes: string[] = [];
  for (const h of linesInText(raw)) for (const line of h.lines) for (const p of THROUGH_RUN_PARTNERS[line] ?? []) {
    if (!h.lines.includes(p)) continue;
    const lineJa = displayLine(line), pJa = displayLine(p);
    const inArea = throughRunKeepHint(p, raw);
    const inTalk = inArea ? null : customerTexts.map((t) => throughRunKeepHint(p, t)).find(Boolean) ?? null;
    notes.push(inArea ? `${lineJa}の直通の${pJa}は手がかり「${inArea}」があるので${pJa}の駅でも探す`
      : inTalk ? `${lineJa}は直通の${pJa}の駅を入れない・会話に手がかり「${inTalk}」（${pJa}の駅も探すか会話で決める）`
      : `${lineJa}は直通の${pJa}の駅を入れない（竹内さんの決め 12/09）`);
  }
  return notes.length ? [...new Set(notes)].join("・") : null;
}
/** ③ 作業員D の呼び名（stationsAlongLine と同じ） */
export const stationsOnLine = (line: string, opts: { prefs?: readonly string[]; contextText?: string | null } = { prefs: ["大阪府"] }) => stationsAlongLine(line, { prefs: ["大阪府"], ...opts });

/**
 * 2026-12-02 作業員L 2代目（作業員D の頼み・「天王寺区又はその周辺」の起点）: 区・市の代表の駅（その区・市にある駅を、通る線の数の多い順・同じなら名前順）。
 *   区は「天王寺区」「大阪市天王寺区」のどちらでも。知らない区は []。地名（ミナミ・キタ）は PLACE_ANCHORS の側。
 */
export function wardHubStations(ward: string, max = 1): string[] {
  const w = String(ward ?? "").normalize("NFKC").replace(/[\s　]/g, "").replace(/(?:又は|または)?(?:その)?(?:周辺|付近|辺り|あたり)$/, "");
  const match = (x: string | null) => !!x && (x === w || x === `大阪市${w}` || x.endsWith(w));
  const st = [...STATION_LINES.keys()].filter((s) => match(wardOfStation(s)));
  return st.sort((a, b) => (STATION_LINES.get(b)?.length ?? 0) - (STATION_LINES.get(a)?.length ?? 0) || a.localeCompare(b)).slice(0, Math.max(0, max));
}

// ───────────── 2026-12-02 作業員L 2代目（作業員D の頼み・竹内さんの決め 12/02 夕 memory 39・40）: ⑬ 乗り換え1回以内・⑮ 環状線圏内・⑯ A と B の間 ─────────────
/**
 * ⑬ 「乗り換え1回以内で行ける」＝時間の上限なしで、乗り換え maxTransfers 回までに着く駅を全部（今の路線の表の最短の乗り方・transit-route.stationsWithin と同じ計算）。
 *   line＝その駅で乗る線（最初の線）・minutes＝乗っている時間＋乗り換えの目安・transfers＝乗り換えの回数。地名（ミナミ・キタ）は PLACE_ANCHORS の両方の駅から（短い方）。
 */
export function stationsWithinTransfers(anchor: string, maxTransfers: number, opts: { prefs?: readonly string[]; maxMinutes?: number | null } = {}): AreaStation[] {
  const starts = anchorStationsOf(anchor);
  const lim = opts.maxMinutes == null ? NO_LIMIT : opts.maxMinutes;
  const lists = starts.map((st) => {
    const { rows } = directReachAny(st, lim, maxTransfers);
    return rows.map((w) => ({ station: w.station, line: displayLine(w.lines[0] ?? ""), minutes: w.minutes, transfers: Math.min(1, w.transfers) as 0 | 1, via: w.lines.join("⇔"), pref: prefOfStation(w.station) }));
  });
  const drop = new Set(starts.flatMap(groupMembers));
  const merged = new Map<string, AreaStation>();
  for (const l of lists) for (const x of l) { if (drop.has(x.station)) continue; const c = merged.get(x.station); if (!c || (c.minutes ?? Infinity) > (x.minutes ?? Infinity)) merged.set(x.station, x); }
  const out = [...merged.values()];
  const f = opts.prefs?.length ? out.filter((x) => x.pref == null || opts.prefs!.includes(x.pref)) : out;
  return f.sort((a, b) => a.transfers - b.transfers || (a.minutes ?? 0) - (b.minutes ?? 0) || a.station.localeCompare(b.station));
}
/** 乗り換え N 回まで（direct-reach は乗り換え0だけ持つので、ここで stationsWithin を呼ぶ） */
function directReachAny(anchor: string, minutes: number, maxTransfers: number): { rows: Array<{ station: string; minutes: number; transfers: number; lines: string[] }> } {
  if (maxTransfers === 0) return { rows: directReach(anchor, minutes).rows };
  const w = stationsWithinRoute(anchor, minutes, { maxTransfers });
  return { rows: w?.stations ?? [] };
}

/** ⑮ 「環状線圏内」＝大阪環状線の駅＋輪の内側の駅（座標が輪の中）。line＝その駅の線のうち最初の1つ・分なし */
export function stationsInsideLoop(opts: { prefs?: readonly string[] } = {}): AreaStation[] {
  const d = transitData();
  // 環状線の駅と、その駅のまとまり（大阪＝梅田・西梅田・北新地 等）は輪の上とみる
  const loopSt = new Set((d.lines["大阪環状線"] ?? []).flatMap((x) => groupMembers(x)));
  const out: AreaStation[] = [];
  for (const [s, lines] of STATION_LINES) {
    const p = stationPoint(s);
    const on = loopSt.has(s);
    if (!on && !(p && !p.approx && insideLoop(p))) continue;
    out.push({ station: s, line: on ? "大阪環状線" : displayLine(lines[0] ?? ""), minutes: null, transfers: 0, via: on ? "大阪環状線" : "輪の内側", pref: prefOfStation(s) });
  }
  const f = opts.prefs?.length ? out.filter((x) => x.pref == null || opts.prefs!.includes(x.pref)) : out;
  return f.sort((a, b) => a.station.localeCompare(b.station));
}

/**
 * ⑯ 「A と B の間」＝A にも B にも、乗り換え無しで maxMinutes 分以内（既定は竹内さんの決め 15分）に行ける駅（2つの起点の積）。
 *   1駅1行: line＝A 側の線／B 側の線（同じなら1つ）・minutes＝遠い方の分（どちらにも何分以内か）。A・B の起点の駅そのものは入らない。
 */
export function stationsBetween(a: string, b: string, opts: { maxMinutes?: number | null; prefs?: readonly string[] } = {}): AreaStation[] {
  const mm = opts.maxMinutes === undefined ? directMaxMinutesDefault() : opts.maxMinutes;
  const best = (rows: AreaStation[]) => { const m = new Map<string, AreaStation>(); for (const x of rows) { const c = m.get(x.station); if (!c || (c.minutes ?? Infinity) > (x.minutes ?? Infinity)) m.set(x.station, x); } return m; };
  const A = best(stationsDirectTo({ station: a, mode: "direct" }, { maxMinutes: mm, prefs: opts.prefs }));
  const B = best(stationsDirectTo({ station: b, mode: "direct" }, { maxMinutes: mm, prefs: opts.prefs }));
  const drop = new Set([...anchorStationsOf(a), ...anchorStationsOf(b)].flatMap(groupMembers));
  const out: AreaStation[] = [];
  for (const [s, x] of A) {
    const y = B.get(s);
    if (!y || drop.has(s)) continue;
    out.push({ station: s, line: x.line === y.line ? x.line : `${x.line}／${y.line}`, minutes: Math.max(x.minutes ?? 0, y.minutes ?? 0), transfers: 0, via: `${a}:${x.via ?? x.line}／${b}:${y.via ?? y.line}`, pref: x.pref });
  }
  return out.sort((p, q) => (p.minutes ?? 0) - (q.minutes ?? 0) || p.station.localeCompare(q.station));
}
