// scripts/lib/map-shape-compare.ts — 地図の細かい段の形の比べ（#1966 ⓪-2・純関数・DB/LLM なし）
//
// 2026-12-28 作業員W2（台帳 #1966 ⓪-2・統括役 12/28 5時台）:
//   「選ぶ側と測る側を会話で分けてください。たとえば会話を2つに分け、片方で段を選んで、もう片方で当たりを測り、入れ替えてもう1回やります」
//   「1つの枠（駅×手先）の番が少ない所は、選ばずに駅だけに戻してください。線は MAP_THIN_N と同じ5番で構いません」
//   「比べの結果には、分けて測った当たりと、分けずに測った当たりを並べて出してください。差が大きい所は膨らみなので、使いません」
// 形＝分かれ道（どの段で次の駅を読むか。段は 駅だけ／駅×場面／駅×札 など呼ぶ側が名を付けて渡す）。順に行う手ではない。
// 当て方は map-check.nextHitOf と同じ1つ（細かい段→駅→全体・MAP_THIN_N 番以上ある段で一番多い次の駅・同じ数は名の順）＝数え方を分野ごとに作らない（#1964）。
//   whole（分けずに）: 全部の番で数え、その番の会話の分を引いて当てる（段を決めた時は nextHitOf の fine と同じ数）。
//   段を選ぶ（pick）: 駅（枠＝駅×手先・手先は呼ぶ側が番を分けて渡す）ごとに、選ぶ側の番が MAP_THIN_N 未満なら駅だけ。足りていれば、
//     選ぶ側の中でその会話を除いて一番当たる段（駅だけより多い時だけ・同じ数なら駅だけ）。
//   pick.whole＝全部の番で選んで全部の番を測る（選ぶのと測るのが同じ会話＝膨らむ・b10cab56 と同じ型の漏れ・今の正は時刻そろえ b1092e9e）。
//   pick.split＝会話を2つの組に分け（shapeFoldOf・会話の名と seed だけで決まる）、片方の組で選び、もう片方の組の番を当てる（入れ替えてもう1回）。
//     当てる時の数えは whole と同じ（その会話を除く全部の番）＝選び方の膨らみだけを測る（数える番の多さは whole と同じ）。
//   pick.strict と strict[段]＝数えるのも片方の組だけ（教わる番が半分＝細かい段ほど不利になる・目安として並べる）。
//   one（全部の駅で1つの段）: 駅ごとに選ばず、選ぶ側の番で一番当たる段を1つだけ決めて全部の駅に使う（番が MAP_THIN_N 未満の駅は駅だけ）。
//     選ぶのは1回だけ＝膨らみが小さい。whole・split・strict の数え方は pick と同じ（駅ごとに選ぶのと並べて比べる）。
//   seeds を複数渡すと組の分け方を変えて平均する（1回の分け方の偶然を減らす）。
// 読む時の注意: その会話を除く当て方（whole・split）は、番の少ない・答えが割れたマスで当たりを下げる（その会話の分を引くと一番多い答えが
//   ひっくり返る＝2026-12-28 の表で 見積の駅だけ 2.3%・問い合わせの駅だけ 0.0%）。strict はこの偏りが無い代わりに教わる番が半分。両方を並べて読む。
// 2026-12-28 作業員W2（#1966 ④・統括役 12/28 5時台の ⓪-2 の決め「1手先＝全部の駅で駅×場面を1つの段・2手先＝駅だけ・使う線＝分けて測った上がり分>0 かつ
//   膨らみ≤上がり分・駅ごとに選ぶ形は使わない」「下がる駅は外さない。代わりに毎朝の数に駅ごとの差（1つの段−駅だけ）を並べて見張る。strict も朝の数に並べる」）:
//   朝の数の口 shapeDailyOf を足した（map-check.mapCheckOf が毎朝読む）。数え方は shapeCompareOf を [駅だけ, 1つの段] で回す＝⓪-2 の「1つの段」と同じ。
//   部品（数え・一番多い答え・細い線）は map-dist から読む（map-check ⇄ ここ の輪を作らない・中身は map-check にあった物と同じ）。
// 2027-01-01 作業員W2（台帳 #2098 ⑧・KB b1092e9e・統括役 01/01「4か所（chainHitOf を含む）・value を新に・版 map-check@3」）:
//   ここの数え（その会話を除く・会話で組に分ける）は、後の時刻の番と後から分かった札も表に入る＝甘い。朝の数の正は map-check の時刻をそろえた数え
//   （shapeDailyTimeOf＝数える番の時に本番が読めた表だけ）で、shapeDailyOf は朝の行の detail.loo に参考として並べる（⓪-2 の比べの道具としては残す）。
import { MAP_THIN_N, mapDistAdd, mapDistTop, type MapDist } from "./map-dist";

/** 駅だけの段の名（細かい鍵を使わない＝素朴な基準） */
export const SHAPE_STATION = "駅だけ";
/** ⓪-2 の決めの1つの段の名（駅×場面＝駅と、その番のお客様の文の場面） */
export const SHAPE_SCENE = "駅×場面";
/** 読む段（⓪-2 の決め・統括役 12/28 5時台「1手先＝全部の駅で駅×場面を1つの段・2手先＝駅だけ」・#1964 の正本へ入れてよい・凍結の守り＝表の札だけは今のまま・
 *  ブレインの材料に効かせる時は別のスイッチ（既定 off）と試験を通してから）。#1964 で正本を別に作る時は、ここを読むかここを消して1つにする（字を2つに書かない） */
export const SHAPE_READ_LEVEL: Readonly<Record<1 | 2, string>> = { 1: SHAPE_SCENE, 2: SHAPE_STATION };
/** 使う線（⓪-2 の決め）: 分けて測った上がり分が 0 より大きく、膨らみ（分けずに−分けて）が上がり分以下。数でない時は使わない */
export function shapeUseLineOf(gain: number, inflation: number): boolean {
  return Number.isFinite(gain) && Number.isFinite(inflation) && gain > 0 && inflation <= gain;
}
/** 場面なしの名（reply-scene の other。turn-situation.turnSceneOf も other を場面なし＝null にする・同じ扱い） */
const SCENE_NONE = "other";
/** 番の場面（前後の空白を除く・空・other・字でない時は null＝場面なし）。駅×場面の鍵と、札を束ねた場面との比べ（map-check の label_scene・#1966 ③）が同じ物を使う */
export function shapeSceneOf(scene: unknown): string | null {
  const s = typeof scene === "string" ? scene.trim() : "";
  return s && s !== SCENE_NONE ? s : null;
}
/** 駅×場面 の鍵（駅か場面が空・場面が other・字でない時は null＝その段では駅に戻す） */
export function shapeSceneKeyOf(node: string | null | undefined, scene: string | null | undefined): string | null {
  const n = typeof node === "string" ? node.trim() : "", s = shapeSceneOf(scene);
  return n && s ? `${n}:${s}` : null;
}

/** 1番の材料: 会話・駅・当てる次の駅・段ごとの細かい鍵（null・空・無い鍵＝その段では駅に戻す） */
export type ShapeSample = { conv: string; node: string; y: string; keys?: Readonly<Record<string, string | null | undefined>> };

export type ShapeCompare = {
  n: number;
  convs: number;
  /** 比べた段（先頭は必ず 駅だけ） */
  levels: string[];
  seeds: number[];
  /** 分けずに測った当たりの数（段を決めて・その会話を除く） */
  whole: Record<string, number>;
  /** 数えるのも片方の組だけで測った当たりの数（seeds の平均） */
  strict: Record<string, number>;
  /** 駅ごとに段を選んだ当たりの数（whole＝同じ番で選ぶ／split＝別の組で選ぶ・seeds の平均／strict＝別の組で選び別の組だけで数える・seeds の平均） */
  pick: { whole: number; split: number; strict: number };
  /** seeds ごとの pick.split と pick.strict の小さい方・大きい方 */
  pickRange: { split: [number, number]; strict: [number, number] };
  /** 全部の駅で1つの段を選んだ当たりの数（数え方は pick と同じ） */
  one: { whole: number; split: number; strict: number };
  /** seeds ごとの one.split と one.strict の小さい方・大きい方 */
  oneRange: { split: [number, number]; strict: [number, number] };
  /** 選んだ段（whole＝全部の番で／split＝seed ごとに [0 の組で選んだ物, 1 の組で選んだ物]）。駅だけの駅も書く。one＝全部の駅で1つの段 */
  chosen: { whole: Record<string, string>; split: Array<[Record<string, string>, Record<string, string>]>; one: { whole: string; split: Array<[string, string]> } };
  /** seed ごとの組の番の数 */
  folds: Array<[number, number]>;
  /** 駅ごとの番と当たり（strict と pick.split・pick.strict は seeds の平均）。pick は上の pick と同じ数え方の、その駅の番の分＝枠（駅×手先）ごとの膨らみを見る */
  byNode: Record<string, { n: number; whole: Record<string, number>; strict: Record<string, number>; pick: { whole: number; split: number; strict: number }; one: { whole: number; split: number; strict: number } }>;
};

/** 会話の組（0・1）。会話の名と seed だけで決まる＝並びや番の数が変わっても同じ会話は同じ組。
 *  FNV-1a の後に混ぜ（murmur3 の fmix32）てから下の1ビットを取る。FNV-1a の下の1ビットは「字の下の1ビットの偶奇」だけで決まり、
 *  seed を変えても組がそっくり入れ替わるだけ（分け方が1通り）になるため（2026-12-28 試験で見つけた） */
export function shapeFoldOf(conv: string, seed = 0): 0 | 1 {
  const s = `${seed}:${conv}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return (h & 1) as 0 | 1;
}

type Counts = { all: Map<string, MapDist>; node: Map<string, MapDist>; fine: Map<string, Map<string, MapDist>> };
const ALL = "*";
const emptyCounts = (): Counts => ({ all: new Map(), node: new Map(), fine: new Map() });
const keyOf = (s: ShapeSample, level: string): string | null => {
  if (level === SHAPE_STATION || !s.keys || !Object.prototype.hasOwnProperty.call(s.keys, level)) return null;
  const k = s.keys[level];
  return typeof k === "string" && k ? k : null;
};
function addSample(c: Counts, s: ShapeSample, levels: readonly string[]): void {
  mapDistAdd(c.all, ALL, s.y);
  mapDistAdd(c.node, s.node, s.y);
  for (const lv of levels) {
    const k = keyOf(s, lv);
    if (!k) continue;
    let m = c.fine.get(lv);
    if (!m) { m = new Map(); c.fine.set(lv, m); }
    mapDistAdd(m, k, s.y);
  }
}
type Tally = { tot: Counts; byConv: Map<string, Counts> };
function countsOf(samples: readonly ShapeSample[], levels: readonly string[]): Tally {
  const tot = emptyCounts(), byConv = new Map<string, Counts>();
  for (const s of samples) {
    addSample(tot, s, levels);
    let c = byConv.get(s.conv);
    if (!c) { c = emptyCounts(); byConv.set(s.conv, c); }
    addSample(c, s, levels);
  }
  return { tot, byConv };
}
/** nextHitOf と同じ戻し方: 細かい段（MAP_THIN_N 番以上）→駅（MAP_THIN_N 番以上）→全体。minus＝その会話の分（同じ番の中で数える時） */
function predictOf(c: Counts, s: ShapeSample, level: string, minus: Counts | null): string | null {
  const k = keyOf(s, level);
  if (k) {
    const f = mapDistTop(c.fine.get(level)?.get(k), minus?.fine.get(level)?.get(k) ?? null);
    if (f.n >= MAP_THIN_N) return f.top;
  }
  const nd = mapDistTop(c.node.get(s.node), minus?.node.get(s.node) ?? null);
  if (nd.n >= MAP_THIN_N) return nd.top;
  return mapDistTop(c.all.get(ALL), minus?.all.get(ALL) ?? null).top;
}
const usable = (s: ShapeSample) => !!s && typeof s.conv === "string" && !!s.conv && typeof s.node === "string" && !!s.node && typeof s.y === "string" && !!s.y;
const levelsOf = (levels: readonly string[]) => [SHAPE_STATION, ...[...new Set(levels)].filter((l) => l !== SHAPE_STATION)];
/** 番が MAP_THIN_N 以上ある駅（選ぶ側の番で数える） */
const thickNodesOf = (xs: readonly ShapeSample[]): Set<string> => {
  const c = new Map<string, number>();
  for (const s of xs) c.set(s.node, (c.get(s.node) ?? 0) + 1);
  return new Set([...c].filter(([, n]) => n >= MAP_THIN_N).map(([k]) => k));
};

/** 駅ごとに段を選ぶ（選ぶ側の番だけで数え、その会話を除いて当てる）。番が MAP_THIN_N 未満の駅・駅だけより多く当たらない駅は 駅だけ */
export function shapeChooseOf(train: readonly ShapeSample[], levels: readonly string[]): Record<string, string> {
  const xs = train.filter(usable);
  const lv = levelsOf(levels);
  const { tot, byConv } = countsOf(xs, lv);
  const byNode = new Map<string, ShapeSample[]>();
  for (const s of xs) { const l = byNode.get(s.node) ?? []; l.push(s); byNode.set(s.node, l); }
  const out: Record<string, string> = {};
  for (const node of [...byNode.keys()].sort()) {
    const ss = byNode.get(node)!;
    if (ss.length < MAP_THIN_N) { out[node] = SHAPE_STATION; continue; }
    let best = SHAPE_STATION, bestHit = -1;
    for (const l of lv) {
      const hit = ss.filter((s) => predictOf(tot, s, l, byConv.get(s.conv) ?? null) === s.y).length;
      if (hit > bestHit) { best = l; bestHit = hit; }
    }
    out[node] = best;
  }
  return out;
}

/** 全部の駅で1つの段を選ぶ（選ぶ側の番だけで数え、その会話を除いて当てる・番が MAP_THIN_N 未満の駅は駅だけで数える）。駅だけより多く当たらない時は 駅だけ */
export function shapeChooseOneOf(train: readonly ShapeSample[], levels: readonly string[]): string {
  const xs = train.filter(usable);
  const lv = levelsOf(levels);
  const { tot, byConv } = countsOf(xs, lv);
  const thick = thickNodesOf(xs);
  let best = SHAPE_STATION, bestHit = -1;
  for (const l of lv) {
    const hit = xs.filter((s) => predictOf(tot, s, thick.has(s.node) ? l : SHAPE_STATION, byConv.get(s.conv) ?? null) === s.y).length;
    if (hit > bestHit) { best = l; bestHit = hit; }
  }
  return best;
}

/** 形の比べ（純関数）。levels＝比べる段の名（駅だけは自動で先頭に足す）。会話・駅・y が空の番は数えない。seeds＝組の分け方（既定 [0]） */
export function shapeCompareOf(samples: readonly ShapeSample[], levels: readonly string[], o: { seeds?: readonly number[] } = {}): ShapeCompare {
  const xs = samples.filter(usable);
  const lv = levelsOf(levels);
  const seeds = o.seeds && o.seeds.length ? [...new Set(o.seeds)] : [0];
  const zero = () => Object.fromEntries(lv.map((l) => [l, 0])) as Record<string, number>;
  const out: ShapeCompare = {
    n: xs.length, convs: new Set(xs.map((s) => s.conv)).size, levels: lv, seeds, whole: zero(), strict: zero(),
    pick: { whole: 0, split: 0, strict: 0 }, pickRange: { split: [Infinity, -Infinity], strict: [Infinity, -Infinity] },
    one: { whole: 0, split: 0, strict: 0 }, oneRange: { split: [Infinity, -Infinity], strict: [Infinity, -Infinity] },
    chosen: { whole: {}, split: [], one: { whole: SHAPE_STATION, split: [] } }, folds: [], byNode: {},
  };
  const nodeRow = (node: string) => out.byNode[node] ?? (out.byNode[node] = { n: 0, whole: zero(), strict: zero(), pick: { whole: 0, split: 0, strict: 0 }, one: { whole: 0, split: 0, strict: 0 } });
  // 分けずに測る（段を決めて・その会話を除く）と、全部の番で選んで全部の番を測る（膨らむ）
  const all = countsOf(xs, lv);
  out.chosen.whole = shapeChooseOf(xs, lv);
  out.chosen.one.whole = shapeChooseOneOf(xs, lv);
  const thickAll = thickNodesOf(xs);
  const wholeHit = (s: ShapeSample, l: string) => predictOf(all.tot, s, l, all.byConv.get(s.conv) ?? null) === s.y;
  for (const s of xs) {
    const r = nodeRow(s.node);
    r.n++;
    for (const l of lv) if (wholeHit(s, l)) { out.whole[l]++; r.whole[l]++; }
    if (wholeHit(s, out.chosen.whole[s.node] ?? SHAPE_STATION)) { out.pick.whole++; r.pick.whole++; }
    if (wholeHit(s, thickAll.has(s.node) ? out.chosen.one.whole : SHAPE_STATION)) { out.one.whole++; r.one.whole++; }
  }
  // 分けて測る（seed ごとに 0 の組で選んで 1 の組を当て、入れ替えてもう1回）
  for (const seed of seeds) {
    const fold: [ShapeSample[], ShapeSample[]] = [[], []];
    for (const s of xs) fold[shapeFoldOf(s.conv, seed)].push(s);
    out.folds.push([fold[0].length, fold[1].length]);
    const pair: [Record<string, string>, Record<string, string>] = [{}, {}];
    const onePair: [string, string] = [SHAPE_STATION, SHAPE_STATION];
    let split = 0, strict = 0, oneSplit = 0, oneStrict = 0;
    for (const f of [0, 1] as const) {
      const train = fold[f], test = fold[1 - f];
      const ch = shapeChooseOf(train, lv);
      pair[f] = ch;
      const one = shapeChooseOneOf(train, lv), thick = thickNodesOf(train);
      onePair[f] = one;
      const c = countsOf(train, lv).tot;
      for (const s of test) {
        const pl = ch[s.node] ?? SHAPE_STATION;
        const r = nodeRow(s.node);
        if (wholeHit(s, pl)) { split++; r.pick.split += 1 / seeds.length; }
        if (predictOf(c, s, pl, null) === s.y) { strict++; r.pick.strict += 1 / seeds.length; }
        const po = thick.has(s.node) ? one : SHAPE_STATION;
        if (wholeHit(s, po)) { oneSplit++; r.one.split += 1 / seeds.length; }
        if (predictOf(c, s, po, null) === s.y) { oneStrict++; r.one.strict += 1 / seeds.length; }
        for (const l of lv) if (predictOf(c, s, l, null) === s.y) { out.strict[l] += 1 / seeds.length; r.strict[l] += 1 / seeds.length; }
      }
    }
    out.chosen.split.push(pair);
    out.chosen.one.split.push(onePair);
    out.one.split += oneSplit / seeds.length;
    out.one.strict += oneStrict / seeds.length;
    out.oneRange.split = [Math.min(out.oneRange.split[0], oneSplit), Math.max(out.oneRange.split[1], oneSplit)];
    out.oneRange.strict = [Math.min(out.oneRange.strict[0], oneStrict), Math.max(out.oneRange.strict[1], oneStrict)];
    out.pick.split += split / seeds.length;
    out.pick.strict += strict / seeds.length;
    out.pickRange.split = [Math.min(out.pickRange.split[0], split), Math.max(out.pickRange.split[1], split)];
    out.pickRange.strict = [Math.min(out.pickRange.strict[0], strict), Math.max(out.pickRange.strict[1], strict)];
  }
  return out;
}

// ─── 朝の1つの段の数（#1966 ④・2026-12-28 作業員W2）─────────────────
/** 朝の数の seed（⓪-2 の比べと同じ5つ・毎朝同じ） */
export const SHAPE_DAILY_SEEDS: readonly number[] = [0, 1, 2, 3, 4];
/** 朝の1つの段の数（割合は % で小数1桁・差は % の点）。駅ごとの差＝1つの段（分けて測る）−駅だけ（分けずに）・strict の差＝1つの段 strict−駅だけ strict（⓪-2 の報告と同じ） */
export type ShapeDaily = {
  level: string; n: number; convs: number; seeds: number;
  /** 組の数（seed×2）と、そのうち level を選んだ数（残りは駅だけを選んだ） */
  folds: number; picked: number;
  /** 駅だけ（分けずに・その会話を除く） */
  station: number;
  /** 1つの段（whole＝全部の番で選んで測る・split＝片方の組で選んで別の組を測る・strict＝数えるのも選ぶ組だけ） */
  one: { whole: number; split: number; strict: number };
  /** strict（数えるのも片方の組だけ）の駅だけと、段を level に決めた物 */
  strict: { station: number; level: number };
  /** 上がり分（1つの段 分けて−駅だけ）・膨らみ（1つの段 全部で−分けて）・使う線（shapeUseLineOf・丸める前の数で決める） */
  gain: number; inflation: number; useLine: boolean;
  /** 駅ごと（番の多い順・同じ数は名の順）: station＝駅だけ・one＝1つの段 分けて・diff＝差・strict＝同じ3つを strict で */
  byNode: Record<string, { n: number; station: number; one: number; diff: number; strict: { station: number; one: number; diff: number } }>;
  /** 下がる駅（差が 0 より小さい駅・差の小さい順・同じ差は名の順）。外さない（見張るだけ）。番が MAP_THIN_N 未満の駅は1つの段でも駅だけ＝差は 0 で入らない */
  down: string[];
  /**
   * 2027-01-01 作業員W2（#2098 ⑧・KB b1092e9e）: 時刻をそろえた数え（map-check.shapeDailyTimeOf が作る）の印。cut＝数えの版（map-time-cut の MAP_TIME_CUT_V）・
   *   lag＝夜の作り直しの遅れの字・noPred＝表が空で当てられない番（外れに数える）。時刻そろえは段を選ばない（読む段は決めで固定）・組に分けない＝
   *   seeds・folds・picked は 0、one.whole・split・strict は同じ数、膨らみ 0。印の無い物はこのファイルの shapeDailyOf（その会話を除く古い数え＝参考）
   */
  cut?: string; lag?: string; noPred?: number;
};
/** 小数1桁（−0 は 0 に＝seed の平均の小さな誤差で差が −0 になる・2026-12-28 試験で見つけた） */
const r1 = (x: number) => Math.round(x * 10) / 10 + 0;
const pctOf = (a: number, n: number) => (n > 0 ? r1((100 * a) / n) : 0);
const ptOf = (a: number, b: number, n: number) => (n > 0 ? r1((100 * (a - b)) / n) : 0);
/** 朝の1つの段の数（純関数）。shapeCompareOf を [駅だけ, level] で回す（⓪-2 の「1つの段」と同じ）。数える番が無い・level が駅だけの時は null（行に書かない） */
export function shapeDailyOf(samples: readonly ShapeSample[], level: string, o: { seeds?: readonly number[] } = {}): ShapeDaily | null {
  if (!level || level === SHAPE_STATION) return null;
  const r = shapeCompareOf(samples, [level], { seeds: o.seeds && o.seeds.length ? o.seeds : SHAPE_DAILY_SEEDS });
  if (!r.n) return null;
  const st = r.whole[SHAPE_STATION] ?? 0;
  const gainRaw = (100 * (r.one.split - st)) / r.n, inflRaw = (100 * (r.one.whole - r.one.split)) / r.n;
  const byNode: ShapeDaily["byNode"] = {};
  const downs: Array<[string, number]> = [];
  for (const [node, x] of Object.entries(r.byNode).sort((a, b) => b[1].n - a[1].n || (a[0] < b[0] ? -1 : 1))) {
    const s0 = x.whole[SHAPE_STATION] ?? 0, t0 = x.strict[SHAPE_STATION] ?? 0;
    byNode[node] = { n: x.n, station: pctOf(s0, x.n), one: pctOf(x.one.split, x.n), diff: ptOf(x.one.split, s0, x.n), strict: { station: pctOf(t0, x.n), one: pctOf(x.one.strict, x.n), diff: ptOf(x.one.strict, t0, x.n) } };
    const d = x.one.split - s0;
    if (d < -1e-9) downs.push([node, d / x.n]);
  }
  let picked = 0;
  for (const pair of r.chosen.one.split) for (const l of pair) if (l === level) picked++;
  return {
    level, n: r.n, convs: r.convs, seeds: r.seeds.length, folds: r.chosen.one.split.length * 2, picked,
    station: pctOf(st, r.n), one: { whole: pctOf(r.one.whole, r.n), split: pctOf(r.one.split, r.n), strict: pctOf(r.one.strict, r.n) },
    strict: { station: pctOf(r.strict[SHAPE_STATION] ?? 0, r.n), level: pctOf(r.strict[level] ?? 0, r.n) },
    gain: r1(gainRaw), inflation: r1(inflRaw), useLine: shapeUseLineOf(gainRaw, inflRaw),
    byNode, down: downs.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).map(([n]) => n),
  };
}
/**
 * その手先の読む段（SHAPE_READ_LEVEL）での当たり（%・純関数）。2026-12-29 作業員W2（#1966 ⑤・統括役 12/29 12時台の決め「2手先は駅で読む（細かい段は素朴を上回るまで使わない）」
 *   「朝の行 backdata:map:thin・next1・next2 の value と赤を決めた段（1手先 駅×場面・2手先 駅）に替え」・KB 12f57af9）:
 *   読む段が駅だけ＝1つの段の数の station（駅だけ・その会話を除く・番の足りない駅は全体へ戻す）・読む段が1つの段の level＝分けて測った one.split
 *   （選ぶ側と測る側を会話で分ける＝⓪-2 の上がり分と同じ数）。読む段を数えていない時（1つの段の数が無い・level が読む段と違う）は null
 *   ＝書く側（map-check.mapMetricRows）は前の段（駅×札）の数を value に置き、value の段の印 value_level が読む段と食い違う赤にする（map-red）
 */
export function shapeReadHitOf(d: Pick<ShapeDaily, "level" | "station" | "one"> | null | undefined, read: string): number | null {
  if (!d) return null;
  if (read === SHAPE_STATION) return d.station;
  return d.level === read ? d.one.split : null;
}
/** 朝の1行（audit-backdata-daily が出す・数と駅の id だけ・本文なし）。src＝表でない番で数えた時の出どころ（例 "記録"＝竹内さんの全部の記録の番・#1966 ③）。渡さない時は今の1行のまま */
export function shapeDailyLineOf(d: ShapeDaily, step: 1 | 2, o: { src?: string } = {}): string {
  const sg = (x: number) => (x > 0 ? `+${x}` : `${x}`);
  const down = d.down.map((n) => `${n} ${sg(d.byNode[n]?.diff ?? 0)}（strict ${sg(d.byNode[n]?.strict.diff ?? 0)}）`).join("・");
  const head = o.src ? `#1966 ③・${o.src}の番` : "#1966 ④";
  // #2098 ⑧（2027-01-01 作業員W2）: 時刻をそろえた数え（印 cut）は段を選ばず組に分けない＝分けて・組・strict の字を出さない（同じ数を2つに見せない）
  if (d.cut) return `地図の先読みの1つの段（${head}・${step}手先・読むのは ${SHAPE_READ_LEVEL[step]}・${d.n}番・時刻そろえ ${d.cut}）: ${d.level} ${d.one.split}%・駅だけ ${d.station}%（上がり分 ${sg(d.gain)}・使う線 ${d.useLine ? "通る" : "通らない"}・段は選ばない＝膨らみ 0・表が空で当てられない ${d.noPred ?? 0}番）・下がる駅 ${down || "なし"}（外さない・赤にしない）`;
  return `地図の先読みの1つの段（${head}・${step}手先・読むのは ${SHAPE_READ_LEVEL[step]}・${d.n}番）: ${d.level} 分けて ${d.one.split}%・駅だけ ${d.station}%（上がり分 ${sg(d.gain)}・膨らみ ${d.inflation}・使う線 ${d.useLine ? "通る" : "通らない"}・組 ${d.picked}/${d.folds} で ${d.level}）・strict ${d.strict.level}% 対 ${d.strict.station}%・下がる駅 ${down || "なし"}（外さない・赤にしない）`;
}
