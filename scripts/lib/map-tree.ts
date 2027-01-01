// scripts/lib/map-tree.ts — 地図の木（駅 → 細かい状態 → お客様の次の通 → 竹内さんの一手 → 次の駅）を竹内さん本人の番の表から組む
//   （台帳 #2004・純関数・LLM 0・DB 0・本文なし・会話 id は木に入れない）。鍵と節の型の正本は app/lib/map-tree-key.ts。
//
// 2026-12-28 作業員W1（台帳 #2004・竹内さん 12/28 11時台 KB f4ffa967「あっている」・83608c4d「ちゃんとデータベース強化」・
//   統括役 12/28 12時台「木の節と枝の名前は #1966 の正本に合わせます。節ごとに、元の印と数が足りるかを出します。分母は「当てはまる番」にします」
//   「新しい木（map-tree）を正本にします。古い木（scene-map-tree.ts・#804）は切り替えるまで印を付けて残す。ブレインと逆算（#2003）が読むのは新しい木だけ」）:
//   理解の書面 ① 形: 木（分かれ道）と網（合流・繰り返し）。駅ごとに 駅 → 細かい状態（#1966 の正本＝駅:場面・場面なしは「（場面なし）」）→
//     お客様の次の通（その番で竹内さんが答えるお客様の通の種類＝表の customer_kind・統括役 12/28 の答え）→ 竹内さんの一手（記録の一手 reply:<意図>／aix:<種類>）。
//     どの節からも、実際に変わった次の駅（表の direction_detail.later[0]＝W2 の map-check の next1 と同じ向き）へ枝。次の駅の木の根につながる＝
//     違う道から同じ駅（合流）・前の駅へ（後退＝繰り返し）。起きた順＝お客様の通 → 竹内さんの一手 → お客様の返事（4段目の nextReply）→ 次の駅。
//   ② 前提: 入口＝竹内さんの番の表 conductor_turn_vectors の行（全部 竹内さん本人＝元の印 takeuchi）。申込以降（direction 申込以降）は当てはまらない番として外す。
//     駅の無い当てはまる番は木に入れず、訳（記録の番に結べない・その他）で数える。地図に無い駅も入れずに数える。
//     例外（統括役 12/28「木の中で決めてください」）: 最初の番＝前の一手が無いだけでそのまま数える／竹内さんが続けて送った番＝お客様の通が無い→「（通なし）」で数える
//     （落とさない）／最後の番＝次の駅が無い→終わり。終わりは 結末が won/applied なら申込・lost なら失注・stalled なら止まり・ほか（open・viewed 等）はまだ。
//     一手は記録の番に結んだ一手（返信の意図まで）で、本人と確かめた一手だけ4段目に入れる（labelNoiseOf の style_writer・aix_no_press・aix_unknown は入れない・
//     KB 584dd29b・#1964 と同じ）。
//   ③ 入れ物: 節＝数・会話・前に進んだ・申込まで・結末の分かる番・申込30日・次の駅の数（番・申込まで・会話）・一手の後の返事の数・ゴールへ一番つながった一手・
//     読む節（薄い節は数の足りる上の段＝「上の段へ戻した」）・元の印。薄い＝番が5未満か会話が3未満（統括役 12/28「1つの会話で5番では薄い」）。
//   ④ 言い直し: 竹内さん本人の番で駅ごとの木を作り、一手の後に実際に行った次の駅へつないで、何手か先まで合流ありでたどれる網にする。
//   当てはまり（③⑤）: 次の駅（1手先）・2手先・申込30日の Brier を、その会話の番を除いて数え（KB b10cab56・12/31 から正は時刻そろえ KB b1092e9e＝古い数えは参考）、駅だけ（素朴な基準）と段ごとに並べる。
//     数え方の部品は W2 の map-dist（一番多い答え）と station-expect-table.looBrierOf（#1964 と同じ）を読む＝数え方を2つに書かない。
//   2026-12-28 #2012 ①（竹内さん 12/28 13時台・KB 7425f2fc）: 4段目の札に返信＋AIX を足した＝reply:<意図>／aix:<種類>／both:<種類>（表の act_kind both で
//     記録の一手が aix の番・map-tree-key.mapTreeActOf）。今までは返信＋AIX の番が AIX だけの番と同じ枝に入っていた（12/28 の表 1,578行のうち both 418・aix 242）。版は map-tree@2。
//     枝ごとの判断の当たり（#2012 ②）は scripts/lib/map-tree-hit.ts（同じ鍵＝mapTreeRowKeysOf）。
import { MAIN_ROUTE, ROUTE_NODES } from "../../app/lib/apply-route-map";
import {
  mapSceneOf, mapTreeActOf, mapTreeBranchOf, mapTreeBuiltAtOf, mapTreeFreshOf, mapTreeKeysOf, mapTreeSceneOf, mapTreeThick,
  MAP_TREE_APPLY, MAP_TREE_END, MAP_TREE_END_JA, MAP_TREE_LEVELS, MAP_TREE_MAX_STEPS, MAP_TREE_METRIC, MAP_TREE_NO_KIND, MAP_TREE_REPLY_OPEN,
  MAP_TREE_BY_CONV_IN_TABLE, MAP_TREE_NODES_TABLE, MAP_TREE_THIN_CONVS, MAP_TREE_THIN_N, MAP_TREE_V,
  type MapTreeBestPath, type MapTreeBranch, type MapTreeByConv, type MapTreeNode, type MapTreeOrigin,
} from "../../app/lib/map-tree-key";
import { mapTreeNodeOk } from "../../app/lib/map-tree-read";
import { mapDistAdd, mapDistTop, type MapDist } from "./map-dist";
import { MAP_FINISHED, MAP_REACHED } from "./map-check";
import { DIRECTION_AFTER_APPLY } from "./turn-backdata";
import { looBrierOf } from "./station-expect-table";
import { MAP_TIME_CUT_V, MAP_TIME_LAG, mapTimeGroupsOf, mapTimeLagLabelOf, timeBrierOf, type MapTimeLag, type MapTreeKnown } from "./map-time-cut";

/** 木に入れる1行（表の行と、結んだ記録の番の一手） */
export type MapTreeRow = {
  conv: string; atMs: number;
  station: string | null; scene: string | null;
  /** その番で竹内さんが答えるお客様の通の種類（表の customer_kind・null＝通なし） */
  ck: string | null;
  /** 一手の後のお客様の返事の種類（表の next_customer_kind・null＝窓が開いている） */
  nck: string | null;
  /** 記録の一手（reply:<意図>／aix:<種類>）。結べない行は null。木の4段目では actKind と合わせて both:<種類>（返信＋AIX）に分ける（mapTreeActOf・#2012 ①） */
  act: string | null;
  /** 本人と確かめた一手（札の揺れが無い） */
  actOwn: boolean;
  /** 表の一手の種類（reply｜aix｜both）と AIX の種類（埋まりの数だけ） */
  actKind: string | null; aixType: string | null;
  /** 実際に変わった次の駅（direction_detail.later の n・1手先・2手先…） */
  later: readonly string[];
  /** 表の outcome_stage（won > applied > viewed > viewing_set > lost > stalled > open） */
  stage: string | null;
  /** 申込30日（null＝まだ分からない） */
  ap30: boolean | null;
  direction: string | null;
  /** 記録の番に結べた行 */
  linked: boolean;
  origin?: MapTreeOrigin;
  /**
   * 2026-12-31 #2098（KB b1092e9e）: 札（later・stage・ap30・nck）が分かった時刻。時刻をそろえた数え（scripts/lib/map-time-cut.mapTreeRowAtOf）が
   * 切りの時刻までに分かった札だけを残すのに使う。無い行（昼の写し・作り物の行）は札を1つも使わない（甘くしない側）
   */
  known?: MapTreeKnown | null;
};

/** 当てはまる番と穴（分母は当てはまる番） */
export type MapTreeFill = {
  rows: number; afterApply: number; applicable: number;
  noStation: number; noStationUnlinked: number; unknownStation: number; placed: number;
  noScene: number; noKind: number; noAct: number; actNoise: number;
  aixTurns: number; aixNoType: number; linked: number;
};
/** 段ごとの埋まり（thinByConvs＝番は足りるが会話が足りない節） */
export type MapTreeDepthFill = { depth: 1 | 2 | 3 | 4; nodes: number; thick: number; turns: number; thickTurns: number; backoff: number; thinByConvs: number };
export type MapTreeTrace = { from: string; path: string[]; steps: number; end: "applying" | "end" | "thin" | "loop" | "max" };
export type MapTreeNetwork = {
  edges: number; thickEdges: number;
  merges: Array<{ to: string; from: string[] }>;
  backEdges: Array<[string, string, number]>;
  traces: MapTreeTrace[];
  /** 申込への一番太い道（駅ごと・道の無い駅は入らない） */
  best: MapTreeBestPath[];
  /** 駅 → 網で申込まで行く見込み（chain）・実際に申込まで行った割合（actual）・番 */
  reach: Record<string, { chain: number; actual: number | null; n: number }>;
  leaves: { thick: number; reachApply: number; stepsMedian: number | null; stepsMax: number };
};
export type { MapTreeBestPath };
export type MapTreeHit = { n: number; hit: number; pct: number | null; noPred: number };
export type MapTreeFit = {
  next1: Record<string, MapTreeHit>;
  next2: { naive: MapTreeHit; treeDirect: MapTreeHit; treeChain: MapTreeHit };
  ap30: Record<string, { n: number; convs: number; brier: number | null; noPred?: number }>;
  /** 2026-12-31 #2098: 数え方（time-cut@1＝時刻をそろえた＝正・loo＝その会話を除く＝参考）と遅れの読み */
  cut?: string; lag?: string;
};
export type MapTreeBuild = {
  v: string; thinN: number; thinConvs: number; mapVersion: string | null;
  /** 地図の駅の指紋（station-expect.stationExpectMapFpOf・駅の id と名前と本線）。読む側（app/lib/map-tree-read.mapTreeOf）は今の地図と違えば読まない（#1964 と同じ） */
  mapFp: string | null;
  /** 駅の名前（木に出る駅の id → 地図の名前・指紋 mapFp と同じ地図から）。読む側は地図を import しない（apply-route-map → route-map-extras の輪を作らない・#1964 の names と同じ） */
  names: Record<string, string>;
  record: { from: string | null; to: string | null; rows: number; convs: number };
  fill: MapTreeFill; depth: MapTreeDepthFill[]; nodes: MapTreeNode[]; network: MapTreeNetwork;
  /** 当てはまり（2026-12-31 #2098 から時刻をそろえた数え＝正・mapTreeFitTimeOf） */
  fit: MapTreeFit;
  /** 古い数え（その会話を除く＝1つ抜き・mapTreeFitOf）＝参考として並べる（KB b1092e9e） */
  fitLoo?: MapTreeFit;
};
/** 薄い節の線（番・会話） */
export type MapTreeThin = { thinN: number; thinConvs: number };
const THIN: MapTreeThin = { thinN: MAP_TREE_THIN_N, thinConvs: MAP_TREE_THIN_CONVS };

const mainIdx = (s: string): number => (MAIN_ROUTE as readonly string[]).indexOf(s);
const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const ymd = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** その番の次の駅（実際に変わった駅の1つ目）。変わらずに終わった番は 申込（won/applied）・end:lost・end:stalled・end:open（まだ） */
export function mapTreeNextOf(r: Pick<MapTreeRow, "later" | "stage">): string {
  const l = r.later.find((x) => typeof x === "string" && x);
  if (l) return l;
  if (r.stage && MAP_REACHED.includes(r.stage)) return MAP_TREE_APPLY;
  if (r.stage === "lost" || r.stage === "stalled") return `${MAP_TREE_END}${r.stage}`;
  return `${MAP_TREE_END}open`;
}
/** 前に進んだ（次の駅が主の道でその駅より先か、申込） */
export function mapTreeAdvancedOf(station: string, next: string): boolean {
  if (next === MAP_TREE_APPLY) return true;
  if (next.startsWith(MAP_TREE_END)) return false;
  const a = mainIdx(station), b = mainIdx(next);
  return a >= 0 && b >= 0 && b > a;
}
/** 当てはまる番（申込以降でない） */
export const mapTreeApplicable = (r: Pick<MapTreeRow, "direction">) => r.direction !== DIRECTION_AFTER_APPLY;

type Acc = MapTreeNode & { convSet: Set<string>; goal: Map<string, number>; nextConv: Map<string, Set<string>>; reachedConv: Set<string>; nextReachedConv: Map<string, Set<string>> };
const topOf = (m: Map<string, number>): string | null => {
  let best: string | null = null, bv = 0;
  for (const k of [...m.keys()].sort()) { const v = m.get(k) ?? 0; if (v > bv) { bv = v; best = k; } }
  return best;
};

/** 木の行の鍵（4段目は返信＋AIX を分けた札＝buildMapTree と枝ごとの当たり #2012 ② が同じ鍵を使う・2026-12-28） */
export function mapTreeRowKeysOf(r: Pick<MapTreeRow, "station" | "scene" | "ck" | "act" | "actOwn" | "actKind">, nodes: Readonly<Record<string, unknown>> = ROUTE_NODES): [string, string, string, string | null] | null {
  return mapTreeKeysOf({ ...r, act: mapTreeActOf(r.act, r.actKind) }, nodes);
}

/** 木を組む（純関数）。thinN・thinConvs＝薄い節の線（番・会話）・nodes＝地図の駅（既定 ROUTE_NODES）・mapFp＝地図の駅の指紋（書き手が今の地図から入れる） */
export function buildMapTree(rows: readonly MapTreeRow[], o: { thinN?: number; thinConvs?: number; mapVersion?: string | null; mapFp?: string | null; nodes?: Readonly<Record<string, unknown>> } = {}): MapTreeBuild {
  const th: MapTreeThin = { thinN: o.thinN ?? THIN.thinN, thinConvs: o.thinConvs ?? THIN.thinConvs };
  const fill: MapTreeFill = { rows: rows.length, afterApply: 0, applicable: 0, noStation: 0, noStationUnlinked: 0, unknownStation: 0, placed: 0, noScene: 0, noKind: 0, noAct: 0, actNoise: 0, aixTurns: 0, aixNoType: 0, linked: 0 };
  const acc = new Map<string, Acc>();
  const fitSamples: MapTreeFitSample[] = [];
  let fromMs = Infinity, toMs = -Infinity;
  const convs = new Set<string>();
  for (const r0 of rows) {
    // 2026-12-28 #2012 ①: 4段目の札は返信＋AIX（表の act_kind both で記録の一手が aix）を both:<種類> に分ける（鍵・節の一手・ゴールへの一手が同じ札）
    const r: MapTreeRow = { ...r0, act: mapTreeActOf(r0.act, r0.actKind) };
    if (Number.isFinite(r.atMs)) { fromMs = Math.min(fromMs, r.atMs); toMs = Math.max(toMs, r.atMs); }
    convs.add(r.conv);
    if (!mapTreeApplicable(r)) { fill.afterApply++; continue; }
    fill.applicable++;
    if (r.linked) fill.linked++;
    if (r.actKind === "aix" || r.actKind === "both") { fill.aixTurns++; if (!r.aixType) fill.aixNoType++; }
    if (!r.station) { fill.noStation++; if (!r.linked) fill.noStationUnlinked++; continue; }
    const keys = mapTreeRowKeysOf(r, o.nodes ?? ROUTE_NODES);
    if (!keys) { fill.unknownStation++; continue; }
    fill.placed++;
    if (!mapSceneOf(r.scene)) fill.noScene++;
    if (!r.ck) fill.noKind++;
    if (!r.act) fill.noAct++;
    else if (!r.actOwn) fill.actNoise++;
    const origin = r.origin ?? "takeuchi";
    const next = mapTreeNextOf(r);
    // 2026-12-31 #2098: 番の時刻と札の分かった時刻も持つ（時刻をそろえた当てはまり＝mapTreeFitTimeOf が切りの時刻までに分かった札だけで当てる）
    if (origin === "takeuchi") fitSamples.push({ conv: r.conv, keys, y1: r.later[0] ?? null, y2: r.later[1] ?? null, ap30: r.ap30, atMs: r.atMs, y1At: r.known?.laterAt[0] ?? null, y2At: r.known?.laterAt[1] ?? null, ap30At: r.known?.ap30At ?? null });
    const reached = !!r.stage && MAP_REACHED.includes(r.stage), finished = !!r.stage && MAP_FINISHED.includes(r.stage);
    const adv = mapTreeAdvancedOf(keys[0], next);
    keys.forEach((k, i) => {
      if (!k) return;
      const depth = (i + 1) as 1 | 2 | 3 | 4;
      const id = `${origin}\u0000${k}`;
      let a = acc.get(id);
      if (!a) {
        a = {
          key: k, origin, depth, station: keys[0], scene: depth >= 2 ? mapTreeSceneOf(r.scene) : null, ck: depth >= 3 ? r.ck ?? MAP_TREE_NO_KIND : null, act: depth === 4 ? r.act : null,
          parent: i ? keys[i - 1] : null, n: 0, convs: 0, advanced: 0, reached: 0, finished: 0, ap30: 0, ap30N: 0, next: {}, nextReply: {}, goalAct: null, readKey: k,
          convSet: new Set<string>(), goal: new Map<string, number>(), nextConv: new Map<string, Set<string>>(), reachedConv: new Set<string>(), nextReachedConv: new Map<string, Set<string>>(),
        };
        acc.set(id, a);
      }
      a.n++; a.convSet.add(r.conv);
      if (adv) a.advanced++;
      if (reached) { a.reached++; a.reachedConv.add(r.conv); const rc = a.nextReachedConv.get(next) ?? new Set<string>(); rc.add(r.conv); a.nextReachedConv.set(next, rc); }
      if (finished) a.finished++;
      if (r.ap30 !== null) { a.ap30N++; if (r.ap30) a.ap30++; }
      const nx = a.next[next] ?? (a.next[next] = [0, 0, 0]);
      nx[0]++; if (reached) nx[1]++;
      const nc = a.nextConv.get(next) ?? new Set<string>(); nc.add(r.conv); a.nextConv.set(next, nc);
      if (depth === 4) { const rk = r.nck ?? MAP_TREE_REPLY_OPEN; a.nextReply[rk] = (a.nextReply[rk] ?? 0) + 1; }
      else if (reached && r.act && r.actOwn) a.goal.set(r.act, (a.goal.get(r.act) ?? 0) + 1);
    });
  }
  // 会話の数・ゴールへの一手（読む節は全部の節の会話の数が出てから）
  for (const a of acc.values()) {
    a.convs = a.convSet.size;
    for (const [k, s] of a.nextConv) { const x = a.next[k]; if (x) x[2] = s.size; }
    a.goalAct = a.depth < 4 ? topOf(a.goal) : null;
    // 2026-12-28 #2003: 会話で数えた申込（節の会話のうち申込まで行った会話・次の駅ごとの同じ数・0 の駅は入れない＝晩の json と quality_daily の detail に入る）
    a.byConv = { reached: a.reachedConv.size, next: Object.fromEntries([...a.nextReachedConv.keys()].sort().map((k) => [k, a.nextReachedConv.get(k)!.size])) };
  }
  // 読む節: 番も会話も足りる一番細かい上の段（駅も足りなければ駅のまま）
  for (const a of acc.values()) {
    let cur: Acc = a;
    for (;;) {
      if (mapTreeThick(cur.n, cur.convs, th.thinN, th.thinConvs) || !cur.parent) break;
      const up = acc.get(`${a.origin}\u0000${cur.parent}`);
      if (!up) break;
      cur = up;
    }
    a.readKey = cur.key;
  }
  const nodes: MapTreeNode[] = [...acc.values()]
    .map(({ convSet: _c, goal: _g, nextConv: _n, reachedConv: _r, nextReachedConv: _nr, ...x }) => x)
    .sort((p, q) => cmp(p.origin, q.origin) || p.depth - q.depth || q.n - p.n || cmp(p.key, q.key));
  const depth: MapTreeDepthFill[] = ([1, 2, 3, 4] as const).map((d) => {
    const xs = nodes.filter((x) => x.depth === d && x.origin === "takeuchi");
    const thick = xs.filter((x) => mapTreeThick(x.n, x.convs, th.thinN, th.thinConvs));
    return {
      depth: d, nodes: xs.length, thick: thick.length, turns: xs.reduce((s, x) => s + x.n, 0), thickTurns: thick.reduce((s, x) => s + x.n, 0),
      backoff: xs.filter((x) => x.readKey !== x.key).length, thinByConvs: xs.filter((x) => x.n >= th.thinN && x.convs < th.thinConvs).length,
    };
  });
  return {
    v: MAP_TREE_V, thinN: th.thinN, thinConvs: th.thinConvs, mapVersion: o.mapVersion ?? null, mapFp: o.mapFp ?? null,
    names: mapTreeNamesOf(nodes, o.nodes ?? ROUTE_NODES),
    record: { from: Number.isFinite(fromMs) ? ymd(fromMs) : null, to: Number.isFinite(toMs) ? ymd(toMs) : null, rows: rows.length, convs: convs.size },
    fill, depth, nodes,
    network: mapTreeNetworkOf(nodes, th),
    fit: mapTreeFitTimeOf(fitSamples, th),
    fitLoo: mapTreeFitOf(fitSamples, th),
  };
}

/** 木に出る駅（節の駅と次の駅）の名前（地図の name・名前の無い駅と終わりは入れない） */
export function mapTreeNamesOf(nodes: readonly MapTreeNode[], map: Readonly<Record<string, unknown>>): Record<string, string> {
  const ids = new Set<string>();
  for (const x of nodes) { ids.add(x.station); for (const k of Object.keys(x.next)) ids.add(k); }
  const out: Record<string, string> = {};
  for (const id of [...ids].sort()) {
    const v = Object.prototype.hasOwnProperty.call(map, id) ? (map as Record<string, { name?: unknown }>)[id] : undefined;
    if (v && typeof v === "object" && typeof v.name === "string" && v.name) out[id] = v.name;
  }
  return out;
}

/**
 * 網（純関数）: 駅の節の次の駅の数から、合流・後退・繰り返し・申込への一番太い道・網で申込まで行く見込み・葉（厚い4段目）から申込までの手数。
 *   厚い枝＝番も会話も足りる枝。traces＝一番多い次の駅をたどる（同じ駅に戻ったら繰り返し＝pickup⇄proposing の往復など）。
 *   best＝厚い枝の割合（枝の番 / 駅の番）の積が一番大きい申込までの道（同じ駅を2度通らない・MAP_TREE_MAX_STEPS 手まで）＝逆算（#2003）が候補に並べる道。
 *   reach＝全部の枝の割合で駅から駅へ進む鎖が申込に着く見込み（申込＝1・終わり＝0）と、その駅の番が実際に申込まで行った割合（結末 won/applied）。
 */
export function mapTreeNetworkOf(nodes: readonly MapTreeNode[], th: MapTreeThin = THIN): MapTreeNetwork {
  const st = nodes.filter((x) => x.depth === 1 && x.origin === "takeuchi").sort((a, b) => mainIdx(a.station) - mainIdx(b.station) || cmp(a.station, b.station));
  const stN = new Map(st.map((s) => [s.station, s.n] as const));
  const thickEdge = new Map<string, Map<string, number>>();
  let edges = 0, thickEdges = 0;
  for (const s of st) {
    const m = new Map<string, number>();
    for (const to of Object.keys(s.next).sort()) { const [n, , c] = s.next[to]; edges++; if (mapTreeThick(n, c, th.thinN, th.thinConvs)) { m.set(to, n); thickEdges++; } }
    thickEdge.set(s.station, m);
  }
  const into = new Map<string, Set<string>>();
  const backEdges: Array<[string, string, number]> = [];
  for (const [from, m] of thickEdge) for (const [to, n] of m) {
    const s = into.get(to) ?? new Set<string>(); s.add(from); into.set(to, s);
    if (mainIdx(to) >= 0 && mainIdx(from) >= 0 && mainIdx(to) < mainIdx(from)) backEdges.push([from, to, n]);
  }
  const merges = [...into].filter(([, s]) => s.size >= 2).map(([to, s]) => ({ to, from: [...s].sort() })).sort((a, b) => b.from.length - a.from.length || cmp(a.to, b.to));
  const topEdge = (from: string): string | null => {
    const m = thickEdge.get(from); if (!m) return null;
    let best: string | null = null, bv = 0;
    for (const [k, v] of m) if (v > bv) { bv = v; best = k; }
    return best;
  };
  const traceFrom = (start: string, first: string | null): MapTreeTrace => {
    const path: string[] = [start];
    const seen = new Set<string>([start]);
    let cur: string | null = first;
    for (;;) {
      if (cur === null) return { from: start, path, steps: path.length - 1, end: "thin" };
      path.push(cur);
      if (cur === MAP_TREE_APPLY) return { from: start, path, steps: path.length - 1, end: "applying" };
      if (cur.startsWith(MAP_TREE_END)) return { from: start, path, steps: path.length - 1, end: "end" };
      if (seen.has(cur)) return { from: start, path, steps: path.length - 1, end: "loop" };
      if (path.length - 1 >= MAP_TREE_MAX_STEPS) return { from: start, path, steps: path.length - 1, end: "max" };
      seen.add(cur);
      cur = topEdge(cur);
    }
  };
  const thickSt = st.filter((s) => mapTreeThick(s.n, s.convs, th.thinN, th.thinConvs));
  const traces = thickSt.map((s) => traceFrom(s.station, topEdge(s.station)));
  // 申込への一番太い道（手数ごとに、その駅に着く一番太い道だけを持って進む・同じ番の太さは鍵の順で決める）
  const pOf = (from: string, to: string): number => { const n = thickEdge.get(from)?.get(to) ?? 0, d = stN.get(from) ?? 0; return d ? n / d : 0; };
  const bestFrom = (start: string): MapTreeBestPath | null => {
    let frontier = new Map<string, { p: number; path: string[] }>([[start, { p: 1, path: [start] }]]);
    let best: { p: number; path: string[] } | null = null;
    for (let k = 1; k <= MAP_TREE_MAX_STEPS && frontier.size; k++) {
      const nxt = new Map<string, { p: number; path: string[] }>();
      for (const u of [...frontier.keys()].sort()) {
        const cur = frontier.get(u)!;
        for (const v of thickEdge.get(u)?.keys() ?? []) {
          if (cur.path.includes(v) || v.startsWith(MAP_TREE_END)) continue;
          const p = cur.p * pOf(u, v);
          if (v === MAP_TREE_APPLY) { if (!best || p > best.p) best = { p, path: [...cur.path, v] }; continue; }
          const o = nxt.get(v);
          if (!o || p > o.p) nxt.set(v, { p, path: [...cur.path, v] });
        }
      }
      frontier = nxt;
    }
    return best ? { from: start, path: best.path, steps: best.path.length - 1, p: Math.round(best.p * 1000) / 1000 } : null;
  };
  const best = thickSt.map((s) => bestFrom(s.station)).filter((x): x is MapTreeBestPath => x !== null);
  const bestBy = new Map(best.map((b) => [b.from, b] as const));
  // 網で申込まで行く見込み（全部の枝・申込＝1・終わりと地図の木に無い駅＝0・繰り返しで収まるまで）
  const v = new Map<string, number>();
  for (let it = 0; it < 500; it++) {
    let delta = 0;
    for (const s of st) {
      let x = 0;
      for (const [to, [n]] of Object.entries(s.next)) x += (n / Math.max(1, s.n)) * (to === MAP_TREE_APPLY ? 1 : to.startsWith(MAP_TREE_END) ? 0 : (v.get(to) ?? 0));
      delta = Math.max(delta, Math.abs(x - (v.get(s.station) ?? 0)));
      v.set(s.station, x);
    }
    if (delta < 1e-9) break;
  }
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const reach: MapTreeNetwork["reach"] = Object.fromEntries(st.map((s) => [s.station, { chain: r3(v.get(s.station) ?? 0), actual: s.n ? r3(s.reached / s.n) : null, n: s.n }]));
  // 葉（厚い4段目）: 一番多い次の駅が申込か、そこから申込への太い道がある葉を「申込までたどれる」・手数＝1＋その道の手数
  const leafSteps: number[] = [];
  let leaves = 0;
  for (const l of nodes.filter((x) => x.depth === 4 && x.origin === "takeuchi" && mapTreeThick(x.n, x.convs, th.thinN, th.thinConvs))) {
    leaves++;
    const dist: MapDist = new Map(Object.entries(l.next).map(([k, [n]]) => [k, n] as [string, number]));
    const first = mapDistTop(dist).top;
    if (first === MAP_TREE_APPLY) leafSteps.push(1);
    else if (first && bestBy.has(first)) leafSteps.push(1 + (bestBy.get(first)?.steps ?? 0));
  }
  const sorted = [...leafSteps].sort((a, b) => a - b);
  return {
    edges, thickEdges, merges, backEdges: backEdges.sort((a, b) => b[2] - a[2] || cmp(a[0], b[0])), traces, best, reach,
    leaves: { thick: leaves, reachApply: leafSteps.length, stepsMedian: sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null, stepsMax: sorted.length ? sorted[sorted.length - 1] : 0 },
  };
}

/**
 * 当てはまりの番（駅から4段目までの鍵・1手先・2手先・申込30日）。2026-12-31 #2098: atMs＝番の時刻・y1At／y2At／ap30At＝札が分かった時刻
 * （時刻をそろえた数え mapTreeFitTimeOf が使う・無い番はその数えに入らない＝甘くしない側）
 */
export type MapTreeFitSample = {
  conv: string; keys: [string, string, string, string | null]; y1: string | null; y2: string | null; ap30: boolean | null;
  atMs?: number; y1At?: number | null; y2At?: number | null; ap30At?: number | null;
};
/** 当てはまりの段の名（その段まで細かく読む・薄い段は上の段へ戻す） */
export const MAP_TREE_FIT_LEVELS = ["駅", "駅:場面", "お客様の通", "一手"] as const;

/**
 * 当てはまり（純関数・その会話の番を除いて数える）: 次の駅（段ごと）・2手先（駅だけ／木で直接／木で1手先を読んでからその駅の1手先）・申込30日の Brier。
 * 2026-12-31 #2098（KB b1092e9e）: 後の時刻の番と後から分かった札も混ざる（甘く出る）＝参考の数え（cut "loo"）。正は mapTreeFitTimeOf
 */
export function mapTreeFitOf(samples: readonly MapTreeFitSample[], th: MapTreeThin = THIN): MapTreeFit {
  type Tab = { all: Map<string, MapDist>; per: Map<string, MapDist>; convs: Map<string, Set<string>> };
  const tab = (): Tab => ({ all: new Map(), per: new Map(), convs: new Map() });
  const t1 = tab(), t2 = tab();
  const add = (t: Tab, conv: string, k: string, y: string) => {
    mapDistAdd(t.all, k, y); mapDistAdd(t.per, `${conv}\u0000${k}`, y);
    const s = t.convs.get(k) ?? new Set<string>(); s.add(conv); t.convs.set(k, s);
  };
  for (const s of samples) for (const k of s.keys) {
    if (!k) continue;
    if (s.y1) add(t1, s.conv, k, s.y1);
    if (s.y2) add(t2, s.conv, k, s.y2);
  }
  /** keys の maxDepth 段から上へ、その会話を除いて番も会話も足りる段の一番多い答え */
  const predict = (t: Tab, conv: string, keys: ReadonlyArray<string | null>, maxDepth: number): string | null => {
    for (let d = Math.min(maxDepth, keys.length); d >= 1; d--) {
      const k = keys[d - 1]; if (!k) continue;
      const top = mapDistTop(t.all.get(k), t.per.get(`${conv}\u0000${k}`));
      const cs = t.convs.get(k);
      const restConvs = (cs?.size ?? 0) - (cs?.has(conv) ? 1 : 0);
      if (mapTreeThick(top.n, restConvs, th.thinN, th.thinConvs)) return top.top;
    }
    return null;
  };
  const hitOf = (): MapTreeHit => ({ n: 0, hit: 0, pct: null, noPred: 0 });
  const done = (h: MapTreeHit): MapTreeHit => ({ ...h, pct: pct(h.hit, h.n) });
  const score = (h: MapTreeHit, p: string | null, y: string) => { h.n++; if (p === null) h.noPred++; else if (p === y) h.hit++; };
  const next1: Record<string, MapTreeHit> = Object.fromEntries(MAP_TREE_FIT_LEVELS.map((l) => [l, hitOf()]));
  const naive2 = hitOf(), direct2 = hitOf(), chain2 = hitOf();
  for (const s of samples) {
    const y1 = s.y1, y2 = s.y2;
    if (y1) MAP_TREE_FIT_LEVELS.forEach((l, i) => score(next1[l], predict(t1, s.conv, s.keys, i + 1), y1));
    if (y2) {
      score(naive2, predict(t2, s.conv, s.keys, 1), y2);
      score(direct2, predict(t2, s.conv, s.keys, 4), y2);
      // 木で1手先を読んでから、その駅の1手先（駅の段・その会話を除く）
      const p1 = predict(t1, s.conv, s.keys, 4);
      score(chain2, p1 && !p1.startsWith(MAP_TREE_END) && p1 !== MAP_TREE_APPLY ? predict(t1, s.conv, [p1], 1) : null, y2);
    }
  }
  const ap = (maxDepth: number) => looBrierOf(samples, (s) => s.ap30, (s) => s.conv, (s) => [...s.keys.slice(0, maxDepth)].reverse(), th.thinN, th.thinConvs);
  return {
    next1: Object.fromEntries(Object.entries(next1).map(([k, h]) => [k, done(h)])),
    next2: { naive: done(naive2), treeDirect: done(direct2), treeChain: done(chain2) },
    ap30: { 全部: ap(0), 駅: ap(1), "駅:場面": ap(2), お客様の通: ap(3), 一手: ap(4) },
    cut: "loo",
  };
}

/**
 * 2026-12-31 作業員W1（#2098・KB b1092e9e・統括役 12/31 10:02）: 当てはまりの時刻をそろえた数え（正・純関数）。番ごとに、本番がその番の時に読めた表
 * （切りの時刻 mapTimeCutOf＝番より前の一番新しい夜の作り直しの日の JST 01:50）より前の番で、札もそこまでに分かった物（y1At・y2At・ap30At）だけで当てる。
 * 数え方は mapTreeFitOf と同じ（段・薄い節の線・2手先の3つ・申込30日の Brier）で、違うのは表だけ（その会話を除かない＝同じ会話の前の番も本番の木に入る）。
 * 番の時刻の無い番は入れない。表が空・段が薄い番は読めない（noPred）
 */
export function mapTreeFitTimeOf(samples: readonly MapTreeFitSample[], th: MapTreeThin = THIN, lag: MapTimeLag = MAP_TIME_LAG): MapTreeFit {
  type Tab = { all: Map<string, MapDist>; convs: Map<string, Set<string>> };
  const tab = (): Tab => ({ all: new Map(), convs: new Map() });
  const t1 = tab(), t2 = tab();
  const timed = samples.filter((s) => typeof s.atMs === "number" && Number.isFinite(s.atMs));
  type Ev = { at: number; t: Tab; s: MapTreeFitSample; y: string };
  const evs: Ev[] = [];
  const fin = (x: number | null | undefined): x is number => typeof x === "number" && Number.isFinite(x);
  for (const s of timed) {
    const a = s.atMs as number;
    if (s.y1 && fin(s.y1At)) evs.push({ at: Math.max(s.y1At, a + 1), t: t1, s, y: s.y1 });
    if (s.y2 && fin(s.y2At)) evs.push({ at: Math.max(s.y2At, a + 1), t: t2, s, y: s.y2 });
  }
  evs.sort((x, y) => x.at - y.at);
  const add = (e: Ev) => {
    for (const k of e.s.keys) {
      if (!k) continue;
      mapDistAdd(e.t.all, k, e.y);
      const cs = e.t.convs.get(k) ?? new Set<string>(); cs.add(e.s.conv); e.t.convs.set(k, cs);
    }
  };
  /** keys の maxDepth 段から上へ、切りの時刻までに分かった番で番も会話も足りる段の一番多い答え */
  const predict = (t: Tab, keys: ReadonlyArray<string | null>, maxDepth: number): string | null => {
    for (let d = Math.min(maxDepth, keys.length); d >= 1; d--) {
      const k = keys[d - 1]; if (!k) continue;
      const top = mapDistTop(t.all.get(k));
      if (mapTreeThick(top.n, t.convs.get(k)?.size ?? 0, th.thinN, th.thinConvs)) return top.top;
    }
    return null;
  };
  const hitOf = (): MapTreeHit => ({ n: 0, hit: 0, pct: null, noPred: 0 });
  const done = (h: MapTreeHit): MapTreeHit => ({ ...h, pct: pct(h.hit, h.n) });
  const score = (h: MapTreeHit, p: string | null, y: string) => { h.n++; if (p === null) h.noPred++; else if (p === y) h.hit++; };
  const next1: Record<string, MapTreeHit> = Object.fromEntries(MAP_TREE_FIT_LEVELS.map((l) => [l, hitOf()]));
  const naive2 = hitOf(), direct2 = hitOf(), chain2 = hitOf();
  let ei = 0;
  for (const g of mapTimeGroupsOf(timed, (s) => s.atMs as number, lag)) {
    while (ei < evs.length && evs[ei].at <= g.cut) add(evs[ei++]);
    for (const s of g.items) {
      const y1 = s.y1, y2 = s.y2;
      if (y1) MAP_TREE_FIT_LEVELS.forEach((l, i) => score(next1[l], predict(t1, s.keys, i + 1), y1));
      if (y2) {
        score(naive2, predict(t2, s.keys, 1), y2);
        score(direct2, predict(t2, s.keys, 4), y2);
        const p1 = predict(t1, s.keys, 4);
        score(chain2, p1 && !p1.startsWith(MAP_TREE_END) && p1 !== MAP_TREE_APPLY ? predict(t1, [p1], 1) : null, y2);
      }
    }
  }
  const ap = (maxDepth: number) => timeBrierOf(timed, {
    y: (s) => s.ap30, conv: (s) => s.conv, keys: (s) => [...s.keys.slice(0, maxDepth)].reverse(), at: (s) => s.atMs as number, knownAt: (s) => s.ap30At ?? null,
  }, { thinN: th.thinN, thinConvs: th.thinConvs, lag });
  return {
    next1: Object.fromEntries(Object.entries(next1).map(([k, h]) => [k, done(h)])),
    next2: { naive: done(naive2), treeDirect: done(direct2), treeChain: done(chain2) },
    ap30: { 全部: ap(0), 駅: ap(1), "駅:場面": ap(2), お客様の通: ap(3), 一手: ap(4) },
    cut: MAP_TIME_CUT_V, lag: mapTimeLagLabelOf(lag),
  };
}

/** 朝の1枚の行（数だけ・本文も会話 id も出さない） */
export function mapTreeLinesOf(b: MapTreeBuild): string[] {
  const f = b.fill;
  const d = b.depth.map((x) => `${MAP_TREE_LEVELS[x.depth - 1]} ${x.nodes}節（厚い ${x.thick}・番の ${pct(x.thickTurns, x.turns) ?? "—"}%・上の段へ戻す ${x.backoff}・会話が足りない ${x.thinByConvs}）`).join("・");
  const n1Of = (f: MapTreeFit) => MAP_TREE_FIT_LEVELS.map((l) => `${l} ${f.next1[l]?.pct ?? "—"}%`).join("・");
  const apOf = (f: MapTreeFit) => Object.entries(f.ap30).map(([k, v]) => `${k} ${v.brier ?? "—"}`).join("・");
  const n1 = n1Of(b.fit);
  const n2 = b.fit.next2;
  const ap = apOf(b.fit);
  // 2026-12-31 #2098: 正＝時刻をそろえた数え（fit）・参考＝その会話を除く古い数え（fitLoo・後から分かった答えも混ざって甘い）
  const timed = b.fit.cut === MAP_TIME_CUT_V;
  const how = timed ? `時刻をそろえた＝その番の時に本番が読めた表だけ・${b.fit.lag ?? ""}` : "その会話を除く";
  const L = b.fitLoo;
  const refN1 = L ? `｜参考 1つ抜き（旧・甘い）: ${n1Of(L)}` : "";
  const refN2 = L ? `｜参考 1つ抜き: 駅だけ ${L.next2.naive.pct ?? "—"}%・木で直接 ${L.next2.treeDirect.pct ?? "—"}%・木で1手先を読んでから ${L.next2.treeChain.pct ?? "—"}%` : "";
  const refAp = L ? `｜参考 1つ抜き: ${apOf(L)}` : "";
  const endJa = (s: string) => MAP_TREE_END_JA[s] ?? s;
  const END_TRACE_JA: Record<MapTreeTrace["end"], string> = { applying: "申込", end: "終わり", thin: "先の枝が薄い", loop: "繰り返し", max: "手数の上限" };
  const tr = b.network.traces.map((t) => `${t.path.join("→")}（${t.end === "end" ? `${endJa(t.path[t.path.length - 1])}で終わり` : END_TRACE_JA[t.end]}）`).join("・");
  const best = b.network.best.map((x) => `${x.path.join("→")} ${x.steps}手 ${Math.round(x.p * 1000) / 10}%`).join("・");
  const reach = Object.entries(b.network.reach).filter(([, r]) => r.n >= b.thinN).map(([k, r]) => `${k} ${Math.round(r.chain * 100)}%（実際 ${r.actual === null ? "—" : Math.round(r.actual * 100)}%）`).join("・");
  return [
    `### 地図の木（#2004・${b.v}・記録 ${b.record.from ?? "—"}〜${b.record.to ?? "—"}・表の行 ${f.rows}・薄い＝${b.thinN}番未満か${b.thinConvs}会話未満）`,
    `- 当てはまる番 ${f.applicable}（申込以降 ${f.afterApply} は外す）・木に入った番 ${f.placed}（${pct(f.placed, f.applicable) ?? "—"}%）・駅なし ${f.noStation}（うち記録の番に結べない ${f.noStationUnlinked}）・地図に無い駅 ${f.unknownStation}`,
    `- 木に入った番の穴: 場面なし ${f.noScene}（${pct(f.noScene, f.placed) ?? "—"}%）・通なし ${f.noKind}・一手なし ${f.noAct}・本人と確かめていない一手 ${f.actNoise}（4段目に入れない）・AIX の種類なし ${f.aixNoType}/${f.aixTurns}`,
    `- 節の埋まり: ${d}`,
    `- 網: 枝 ${b.network.edges}（厚い ${b.network.thickEdges}）・合流 ${b.network.merges.length}・後退 ${b.network.backEdges.length}・厚い葉 ${b.network.leaves.thick} のうち申込までたどれる ${b.network.leaves.reachApply}・手数の中央 ${b.network.leaves.stepsMedian ?? "—"}・最大 ${b.network.leaves.stepsMax}`,
    `- 一番多い次をたどる: ${tr || "—"}`,
    `- 申込への一番太い道（枝の割合の積）: ${best || "—"}`,
    `- 網で申込まで行く見込み（全部の枝の鎖・実際＝その駅の番が申込まで行った割合）: ${reach || "—"}`,
    `- 次の駅（${how}・${b.fit.next1["駅"]?.n ?? 0}番${timed ? `・読めない ${b.fit.next1["駅"]?.noPred ?? 0}` : ""}）: ${n1}${refN1}`,
    `- 2手先（${n2.naive.n}番）: 駅だけ ${n2.naive.pct ?? "—"}%・木で直接 ${n2.treeDirect.pct ?? "—"}%・木で1手先を読んでから ${n2.treeChain.pct ?? "—"}%${refN2}`,
    `- 申込30日の Brier（小さいほど良い・${b.fit.ap30["駅"]?.n ?? 0}番）: ${ap}${refAp}`,
  ];
}

/**
 * quality_daily の1行（value＝厚い節の割合・n＝木に入った番・detail＝数と厚い節だけ）。書き手（map-tree-build）は表 map_tree_nodes へも書く。
 * byConvIn（2026-12-28 #2003・竹内さんの OK〔問い 5a11a98c・KB 008d55cd〕）: 表の列 by_conv に今晩の組を書けた時だけ MAP_TREE_BY_CONV_IN_TABLE を渡す
 *   ＝detail の節から会話で数えた申込（byConv）を外し、印 byConvIn を置く（正本は列の1つ・読む側 map-tree-server が列から付ける）。渡さない晩は今まで通り（節に byConv・印なし）
 */
export function mapTreeQualityRow(b: MapTreeBuild, day: string, builtAt: string, o: { byConvIn?: typeof MAP_TREE_BY_CONV_IN_TABLE } = {}): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  const all = b.depth.reduce((s, x) => s + x.nodes, 0), thick = b.depth.reduce((s, x) => s + x.thick, 0);
  const inTable = o.byConvIn === MAP_TREE_BY_CONV_IN_TABLE;
  const nodes = b.nodes.filter((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs));
  return {
    day, metric: MAP_TREE_METRIC, scope: "all", value: pct(thick, all), n: b.fill.placed, source: "map-tree-build",
    detail: {
      v: b.v, built_at: builtAt, thinN: b.thinN, thinConvs: b.thinConvs, mapVersion: b.mapVersion, mapFp: b.mapFp, names: b.names, record: b.record, fill: b.fill, depth: b.depth, network: b.network, fit: b.fit,
      // 2026-12-31 #2098: 古い数え（その会話を除く）を参考として並べる（fit が時刻をそろえた正）
      ...(b.fitLoo ? { fitLoo: b.fitLoo } : {}),
      nodes: inTable ? nodes.map(({ byConv: _byConv, ...x }) => x) : nodes,
      ...(inTable ? { byConvIn: MAP_TREE_BY_CONV_IN_TABLE } : {}),
    },
  };
}

/**
 * 会話で数えた申込の置き場（純関数・2026-12-28 #2003）: 表に今晩の組を書けて（表がある・書けた）、列 by_conv もあった晩だけ表の列（MAP_TREE_BY_CONV_IN_TABLE）。
 * 表が無い・列がまだ無い（DDL の前）・表に書けなかった（w が null）晩は undefined＝今まで通り detail の節に入れる
 */
export function mapTreeByConvInOf(w: { wrote: number; skipped?: string; noCols?: string[] } | null): typeof MAP_TREE_BY_CONV_IN_TABLE | undefined {
  return w && !w.skipped && w.wrote > 0 && !(w.noCols ?? []).includes("by_conv") ? MAP_TREE_BY_CONV_IN_TABLE : undefined;
}

/**
 * 試験の写し（app/lib/map-tree-snapshot.ts の中身・#2004 ④）: 読む側（map-tree-read.mapTreeOf）が使う物だけ（版・作った時刻・線・指紋・駅の名前・記録・申込への道・厚い節）。
 * 問題集の会話は書き手が木を組む前に除く（excludedConvs＝除いた会話の数）。本文も会話 id も入らない
 */
export function mapTreeSnapshotOf(b: MapTreeBuild, builtAt: string, excludedConvs: number): Record<string, unknown> {
  return {
    v: b.v, built_at: builtAt, thinN: b.thinN, thinConvs: b.thinConvs, mapVersion: b.mapVersion, mapFp: b.mapFp, names: b.names, record: b.record,
    excludedConvs, network: { best: b.network.best },
    nodes: b.nodes.filter((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)),
  };
}
/** 写しのファイルの字（頭の注・1節1行） */
export function mapTreeSnapshotFileOf(snap: Record<string, unknown>): string {
  const { nodes, ...head } = snap as { nodes: unknown[] } & Record<string, unknown>;
  return [
    "// app/lib/map-tree-snapshot.ts — 地図の木の試験の写し（自動で作った木・手で直さない）",
    "// 作り方: npx tsx --env-file=.env.local scripts/map-tree-build.ts --snapshot [--rows=<jsonl>]（竹内さん本人の番の表から問題集の会話を除いて作る・本文も会話 id も入れない）",
    "// 読む所: app/lib/map-tree-server.ts（試験の回だけ・本番は quality_daily の route:map_tree）。地図の駅の id・名前・本線が変わったら作り直す（試験 map-tree-server.test.ts が止める）",
    "export const MAP_TREE_SNAPSHOT: unknown = {",
    ...Object.entries(head).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    ' "nodes": [',
    nodes.map((x) => `  ${JSON.stringify(x)}`).join(",\n"),
    " ],",
    "};",
    "",
  ].join("\n");
}

// ─── 表 map_tree_nodes（2026-12-28 作業員W1・台帳 #2004 ⑦・竹内さん 12/28 13時台「作ってよい（オススメ）」・当てるのは統括役・DDL は app/api/migrate-schema/route.ts）───
//   1節1行・日ごとに1組（day＝作った晩の JST の日）＝節ごとの数と履歴。一番新しい組が is_current（古い組は false にするだけ＝消さない）。
//   枝 branch: reply＝本線（この木）・followup＝お客様が黙った時の追客の枝（W2 #2002 (a) の晩の json <exam-cache>/map-tree/followup.json を同じ書き手が入れる
//   ＝表の書き手は1か所・W2 と 12/28 14時台に1通で合わせた形）。数だけ（お客様の名前・本文・会話 id は入れない）。
// 表の名の正本は app/lib/map-tree-key（読み手 map-tree-server と同じ物・2026-12-28 #2003 で移した）
export { MAP_TREE_NODES_TABLE };
/** 表の列（DDL と同じ順・試験が migrate-schema の CREATE TABLE と突き合わせる） */
export const MAP_TREE_NODES_COLS = [
  "day", "origin", "key", "branch", "depth", "station", "scene", "ck", "act", "parent", "read_key", "thick",
  "n", "convs", "advanced", "reached", "finished", "ap30", "ap30_n", "next_stations", "next_reply", "goal_act", "v", "map_fp", "is_current", "built_at",
] as const;
/**
 * 後から足す列（2026-12-28 作業員W1 #2003・統括役 12/28 16時台「答えが来るまでは、会話ごとの申込の数を表の列にせず、晩の json と quality_daily の detail に置いて作ってください。
 *   答えが「足す」なら、migrate-schema に ADD COLUMN IF NOT EXISTS の1行を足すだけで済む形にしておいてください」）:
 *   by_conv＝会話で数えた申込（MapTreeNode.byConv）。竹内さんの OK（問い 5a11a98c「足す（オススメ）」・KB 008d55cd）で migrate-schema に1行を足した（当てるのは統括役）:
 *     ALTER TABLE map_tree_nodes ADD COLUMN IF NOT EXISTS by_conv JSONB;  -- 会話で数えた申込（reached＝節の会話のうち申込まで行った会話・next＝次の駅ごと）
 *   書き手（writeMapTreeNodes）は列があるかを毎晩確かめ、無い晩は行からこの列を外して書く＝列を足した晩から書く。
 *   列に書けた晩は quality_daily の detail の節から外す（mapTreeByConvInOf → mapTreeQualityRow の byConvIn・読む側は map-tree-server が列から付ける）
 */
export const MAP_TREE_NODES_OPT_COLS = ["by_conv"] as const;
/** upsert の鍵（主の鍵と同じ） */
export const MAP_TREE_NODES_CONFLICT = "day,origin,key";
export type MapTreeNodeRecord = {
  day: string; origin: MapTreeOrigin; key: string; branch: MapTreeBranch; depth: 1 | 2 | 3 | 4;
  station: string; scene: string | null; ck: string | null; act: string | null; parent: string | null; read_key: string; thick: boolean;
  n: number; convs: number; advanced: number; reached: number; finished: number; ap30: number; ap30_n: number;
  next_stations: Record<string, [number, number, number]>; next_reply: Record<string, number>; goal_act: string | null;
  v: string; map_fp: string | null; is_current: boolean; built_at: string;
  /** 後から足す列（MAP_TREE_NODES_OPT_COLS）。会話で数えた申込が無い節（追客の枝・古い json）は null */
  by_conv: MapTreeByConv | null;
};
/** 追客の枝の晩の json（W2 の書き手・頭は tree.json と同じ v・built_at・mapFp・thinN・thinConvs・nodes は MapTreeNode の配列） */
export type MapTreeFollowup = { nodes: MapTreeNode[]; thinN: number; thinConvs: number; builtAt: string };
/** 追客の枝の json を表に入れてよい古さ（同じ晩＝作って12時間の内） */
export const MAP_TREE_FOLLOWUP_MAX_AGE_HOURS = 12;

/**
 * 追客の枝の晩の json を読む（純関数）。同じ版・同じ地図の指紋・作って12時間の内の時だけ。節は形が合って追客の枝（mapTreeBranchOf＝followup）の物だけ。
 * 無い・読めない・合わない時は { why }（本線だけを表に入れて、書き手が訳を1行残す）
 */
export function mapTreeFollowupOf(text: string | null | undefined, o: { nowMs: number; mapFp: string | null }): MapTreeFollowup | { why: string } {
  if (!text) return { why: "追客の枝の json が無い" };
  let d: unknown;
  try { d = JSON.parse(text); } catch { return { why: "追客の枝の json が読めない" }; }
  const x = (d && typeof d === "object" && !Array.isArray(d) ? d : {}) as Record<string, unknown>;
  if (x.v !== MAP_TREE_V) return { why: `版が違う（${String(x.v).slice(0, 20)}）` };
  if ((typeof x.mapFp === "string" ? x.mapFp : null) !== o.mapFp) return { why: "地図の駅の指紋が違う" };
  const builtAt = mapTreeBuiltAtOf(x);
  if (!builtAt || !mapTreeFreshOf(builtAt, o.nowMs, MAP_TREE_FOLLOWUP_MAX_AGE_HOURS).fresh) return { why: "同じ晩に作った json でない" };
  const thinN = Number(x.thinN), thinConvs = Number(x.thinConvs);
  if (!Number.isFinite(thinN) || thinN < 1 || !Number.isFinite(thinConvs) || thinConvs < 1 || !Array.isArray(x.nodes)) return { why: "頭か節の形が違う" };
  const nodes = (x.nodes as unknown[]).filter((n): n is MapTreeNode => mapTreeNodeOk(n) && mapTreeBranchOf(n) === "followup");
  return { nodes, thinN, thinConvs, builtAt };
}

/**
 * 表の行（純関数）: 本線の木の全部の節（厚いかの印つき）＋追客の枝の節（追客の枝でない節・本線と同じ鍵の節は捨てて数える）。
 * day＝作った晩の JST の日・builtAt＝今晩の作った時刻（追客の枝の行も同じ組に入れる）
 */
export function mapTreeNodeRecordsOf(b: Pick<MapTreeBuild, "v" | "nodes" | "thinN" | "thinConvs" | "mapFp">, o: { day: string; builtAt: string; followup?: MapTreeFollowup | null }): { rows: MapTreeNodeRecord[]; followup: number; dropped: number } {
  const seen = new Set<string>();
  const rows: MapTreeNodeRecord[] = [];
  const rec = (x: MapTreeNode, branch: MapTreeBranch, thin: MapTreeThin): MapTreeNodeRecord => ({
    day: o.day, origin: x.origin, key: x.key, branch, depth: x.depth, station: x.station, scene: x.scene, ck: x.ck, act: x.act, parent: x.parent, read_key: x.readKey,
    thick: mapTreeThick(x.n, x.convs, thin.thinN, thin.thinConvs), n: x.n, convs: x.convs, advanced: x.advanced, reached: x.reached, finished: x.finished,
    ap30: x.ap30, ap30_n: x.ap30N, next_stations: x.next, next_reply: x.nextReply, goal_act: x.goalAct, v: b.v, map_fp: b.mapFp, is_current: true, built_at: o.builtAt,
    by_conv: x.byConv ?? null,
  });
  for (const x of b.nodes) {
    const k = `${x.origin}|${x.key}`;
    if (seen.has(k)) continue;
    seen.add(k);
    rows.push(rec(x, mapTreeBranchOf(x), b));
  }
  let followup = 0, dropped = 0;
  for (const x of o.followup?.nodes ?? []) {
    const k = `${x.origin}|${x.key}`;
    if (mapTreeBranchOf(x) !== "followup" || seen.has(k)) { dropped++; continue; }
    seen.add(k);
    rows.push(rec(x, "followup", o.followup!));
    followup++;
  }
  return { rows, followup, dropped };
}

type NodesRes = PromiseLike<{ error: { message: string; code?: string } | null }>;
/** 表に書く口（本番は supabase-js・試験は作り物） */
export type MapTreeNodesClient = {
  from: (t: string) => {
    select: (cols: string) => { limit: (n: number) => NodesRes };
    upsert: (rows: unknown[], o: { onConflict: string }) => NodesRes;
    update: (v: Record<string, unknown>) => { eq: (col: string, v: unknown) => { lt: (col: string, v: string) => NodesRes } };
  };
};
/** 表が無い時の誤り（Postgres 42P01・PostgREST PGRST205・言葉）＝まだ当てていない */
export const mapTreeNodesMissing = (e: { message: string; code?: string } | null | undefined): boolean =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message));

/** 列が無い時の誤り（Postgres 42703・PostgREST PGRST204・言葉）＝後から足す列（MAP_TREE_NODES_OPT_COLS）をまだ当てていない。表が無い時の誤りとは別に確かめる（表の確かめの後だけ） */
export const mapTreeNodesColMissing = (e: { message: string; code?: string } | null | undefined): boolean =>
  !!e && (e.code === "42703" || e.code === "PGRST204" || /column \S+ does not exist|could not find the '[^']+' column/i.test(e.message));

/**
 * 表に書く（表がある時だけ・無い時は書かずに skipped）。今晩の組を upsert し、前の組（is_current で built_at が今晩より前）は is_current=false にする（消さない）。
 * 後から足す列（MAP_TREE_NODES_OPT_COLS）は列がある晩だけ書く（無い晩は行から外して noCols に名前）。書けない時は投げる（黙って0にしない・aix-registry の書き手と同じ）
 */
export async function writeMapTreeNodes(sb: MapTreeNodesClient, rows: ReadonlyArray<MapTreeNodeRecord>, builtAt: string, chunk = 500): Promise<{ wrote: number; skipped?: string; noCols?: string[] }> {
  const probe = await sb.from(MAP_TREE_NODES_TABLE).select("day").limit(1);
  if (probe.error) {
    if (mapTreeNodesMissing(probe.error)) return { wrote: 0, skipped: "表 map_tree_nodes がまだ無い" };
    throw new Error(`${MAP_TREE_NODES_TABLE} を読めない: ${probe.error.message}`);
  }
  const noCols: string[] = [];
  for (const c of MAP_TREE_NODES_OPT_COLS) {
    const p = await sb.from(MAP_TREE_NODES_TABLE).select(c).limit(1);
    if (!p.error) continue;
    if (mapTreeNodesColMissing(p.error)) { noCols.push(c); continue; }
    throw new Error(`${MAP_TREE_NODES_TABLE} を読めない（${c}）: ${p.error.message}`);
  }
  const put: ReadonlyArray<Record<string, unknown>> = noCols.length
    ? rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !noCols.includes(k))))
    : (rows as ReadonlyArray<Record<string, unknown>>);
  for (let i = 0; i < put.length; i += chunk) {
    const { error } = await sb.from(MAP_TREE_NODES_TABLE).upsert(put.slice(i, i + chunk) as unknown[], { onConflict: MAP_TREE_NODES_CONFLICT });
    if (error) throw new Error(`${MAP_TREE_NODES_TABLE}: ${error.message}`);
  }
  const { error } = await sb.from(MAP_TREE_NODES_TABLE).update({ is_current: false }).eq("is_current", true).lt("built_at", builtAt);
  if (error) throw new Error(`${MAP_TREE_NODES_TABLE} の前の組: ${error.message}`);
  return noCols.length ? { wrote: rows.length, noCols } : { wrote: rows.length };
}
