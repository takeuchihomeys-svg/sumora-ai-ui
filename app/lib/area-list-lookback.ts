// app/lib/area-list-lookback.ts — 空の希望エリアを1駅で埋める時、前の通でお客様が並べた駅の列で書く（純関数・LLM/DB なし・2026-12-12 作業員S2）
//
// 竹内さん 12/12「地域や駅についてちゃんと読みとることが出来るように 読み取る力強化する」「他の場合でもちゃんと判断できるようにする」。
// 実物 e8154cab（会話 37677382・12/03）を本番 DB で追った:
//   03:42 お客様「最寄りは、阪神線で 千船・杭瀬・大物・阪神尼崎・出屋敷・尼崎センタープール・武庫川」「このあたりで至急探してほしいです」
//         → この時お客様の行（property_customers）が無かった。webhook の isFormatMessage の語（家賃・間取り・駅・区…）に1つも当たらず
//           autoParseFormat は動かず（jev_shadow_logs に 03:42 の分類の行なし）、条件ブレインは行が無いので何もしない＝駅の列はどこにも書かれなかった
//   05:18 「1DK〜1LDKでの間取りで…」で行ができた（raw_format_text はこの1通だけ・desired_area は空）。前の通は読み直さない
//   05:23 「大物で物件はないですか？」→ 条件ブレイン（condition_brain:a63cd129）が空の desired_area に「大物」の1駅を書いた
//         （スタッフは問いとして答えた「大物ではペット飼育可能なお部屋募集に出ておりませんでした」＝希望を大物に絞ったのではない）
//   関所（pref-map-write-arbiter）は空→1駅を「狭め」と見ないので通した。潰れたのは関所でなく「行ができる前の通を誰も読み直さない」所。
// 決まり（推測で埋めない）:
//   - 今の desired_area が空の時だけ（あれば今まで通り）
//   - 書こうとする値の語が全部、表（osaka-geo）の駅に当たる時だけ
//   - 前の通（同じ会話のお客様の発言・新しい順）の1行に、表の駅が2つ以上「・、,/ 空白」で並んでいて、書こうとする駅が全部その中にある時だけ、その並びで書く
//   - 並びはお客様の書いた語のまま（表に無い語は書く口の desired-area-stations が「読めなかった駅」に回す）
//   - 物件の話の行（物件・号室・内装・写真・画像・空き・募集・URL・[画像]・【物件）と、狭める言い方（だけ・のみ・絞・やっぱり・変更）の今の通では使わない
// スイッチ AREA_LIST_LOOKBACK（既定 off・段階で読む）。配線は condition-write-arbiter-server.ts（brain_bridge・condition_brain の口）
import { STATION_LINES, normStation } from "./osaka-geo";
import { stagedOnGlobal } from "./staged-global";

type Env = Record<string, string | undefined>;
export const AREA_LIST_LOOKBACK = "AREA_LIST_LOOKBACK";
export const areaListLookbackOn = (env?: Env) => stagedOnGlobal("AREA_LIST_LOOKBACK", env);

const nf = (s: unknown) => String(s ?? "").normalize("NFKC");
const SPLIT_RE = /[・、,，/／\s]+/;
/** 物件の話の行（駅の名が物件名・送った物件の駅として出る）は希望の駅の並びに使わない */
const PROPERTY_LINE_RE = /物件|号室|内装|写真|画像|空き|空室|募集|https?:\/\/|\[画像\]|【物件/;
/** 今の通が狭める言い方なら、前の並びで広げない */
export const NARROW_WORD_RE = /だけ|のみ|絞|やっぱり|変更|変え|以外/;
const NOT_STATION = new Set(["大阪", "日本", "中央", "北", "南", "東", "西"]);

/** 語→表の駅（当たらなければ null）。「駅」の付け外し・「〇〇前」の省き（尼崎センタープール→尼崎センタープール前）も見る */
export function stationOfWord(word: string): string | null {
  const w = nf(word).trim().replace(/駅$/, "");
  if (w.length < 2 || NOT_STATION.has(w)) return null;
  for (const c of [w, `${w}前`]) {
    if (STATION_LINES.has(c)) return c;
    const n = normStation(c);
    if (n && STATION_LINES.has(n) && !NOT_STATION.has(n)) return n;
  }
  return null;
}

export type AreaList = { words: string[]; stations: string[] };

/** 1行から駅の並び（表の駅に当たる語が続けて2つ以上）を取る。並びが複数なら一番長い物 */
export function stationListOfLine(line: string): AreaList | null {
  if (PROPERTY_LINE_RE.test(line)) return null;
  const toks = nf(line).split(SPLIT_RE).map((t) => t.replace(/^(?:の|で|は|と|や)/, "").replace(/(?:の|で|は|と|や|など|等|周辺|あたり|辺り|付近)+$/, "").trim()).filter(Boolean);
  let best: AreaList | null = null;
  let cur: AreaList = { words: [], stations: [] };
  const flush = () => { if (cur.stations.length >= 2 && (!best || cur.stations.length > best.stations.length)) best = cur; cur = { words: [], stations: [] }; };
  for (const t of toks) {
    const s = stationOfWord(t);
    if (s) { cur.words.push(t.replace(/駅$/, "")); cur.stations.push(s); } else flush();
  }
  flush();
  return best;
}

/**
 * 空の desired_area に書こうとする値（1駅など）が、前の通でお客様が並べた駅の列の一部なら、その列で書く値を返す（変えない時は null）
 * @param proposed 書き手が書こうとする desired_area
 * @param current 今の desired_area
 * @param turnText 今の番のお客様の発言（狭める言い方の見分け）
 * @param earlierTexts 同じ会話のお客様の前の発言（新しい順）
 */
export function widenFromEarlierList(proposed: unknown, current: unknown, turnText: string | null | undefined, earlierTexts: ReadonlyArray<string | null | undefined>): { value: string; from: string; stations: string[] } | null {
  if (nf(current).trim()) return null;
  const p = nf(proposed).trim();
  if (!p) return null;
  if (NARROW_WORD_RE.test(nf(turnText))) return null;
  const want = p.split(SPLIT_RE).filter(Boolean).map((w) => stationOfWord(w));
  if (!want.length || want.some((x) => !x)) return null;
  for (const text of earlierTexts) {
    for (const line of nf(text).split(/\n+/)) {
      const l = stationListOfLine(line);
      if (!l || l.stations.length <= want.length) continue;
      const set = new Set(l.stations);
      if (!want.every((w) => set.has(w as string))) continue;
      return { value: [...new Set(l.words)].join("・"), from: p, stations: l.stations };
    }
  }
  return null;
}
