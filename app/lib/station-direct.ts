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
import { transitData } from "./transit-route";
import { wardOfStation } from "./osaka-geo";
import { shortLineName, type TransitData } from "./transit-core";
import { RELATIVE_AREA_RULE } from "./osaka-area-profile";
import { directReach } from "./direct-reach";

/** D の condition-tiers.ts と同じ形（D の型ができたらそちらを import する） */
export type AreaAnchor = { station: string; mode: "direct" | "near"; maxMinutes?: number | null };
export type AreaStation = { station: string; line: string; minutes: number | null; transfers: 0 | 1; /** 乗る経路（直通の運転の名前・路線の名前） */ via?: string; /** 府県（分からなければ null） */ pref?: string | null };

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
export function stationsDirectTo(anchor: AreaAnchor, opts: { maxMinutes?: number | null; prefs?: readonly string[]; data?: TransitData } = {}): AreaStation[] {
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
