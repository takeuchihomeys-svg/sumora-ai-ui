// app/lib/map-tree-routes.ts — 逆算の道を何通りか並べる（純関数・LLM 0・DB 0・台帳 #2003・読むのは map-tree-key と map-tree-read だけ）
//
// 2026-12-28 作業員W1（台帳 #2003・柱4 地図の土台・KB b4b99aa9・d80d7667・fb3df722・P0 9eb6aa9c・理解の書面は台帳 #2003 の next_step）:
//   私の要約（竹内さん 12/28 11時台の決め b4b99aa9）: 逆算は道を何通りか想定し、その中で申込に一番近い道をブレインが選ぶ（決まった1本の道で先を読まない）。
//   統括役 12/28 13時台の決め（私の要約）: ① k は 3 で始める（引数・k=5 の入る割合も同じ記録に並べる）② 並べ方は「木の1つ目＋駅の段で埋める」
//     ③ RAG の似た番（#1890）の2手先の候補に入る割合は #2003 の中で W1 が測る（夜の物差し）④ 道は駅ごとの実際の申込の割合と並べて出す
//     （入口の駅の 2% を読み違えない・#2004 ④ の②で木の1行からは道を外した）。
//   統括役 12/28 16時台の OK（私の要約）: スイッチ MAP_TREE_ROUTES_LINE（既定 off）・つなぐのは route-map-extras の1行だけ（brain-core は触らない）・
//     会話ごとの申込の数は表の列にせず晩の json と quality_daily の detail に（MapTreeNode.byConv）。
//   形＝分かれ道（候補は決定論で作り、どの道で進めるかを選ぶのはブレイン）。どの道も 申込 か 1手先で止める（網に申込への太い道が無い候補）で終わる。
//   ここで作るのは地図の数の側（#2004 の木の節の次の駅＋駅の段・網の一番太い道）。似た番の後の流れ（#1890）の候補は今夜の数の後に並べ方を決める。
//   数は全部、竹内さん本人の番（木の厚い節だけ・map-tree-read.mapTreeOf）。道の数と網の割合は番で数え、実際に申込まで行った割合は会話で数える
//   （木に会話の数 byConv がある晩・無い古い木は番で数えて「番」と書く）。お客様の言葉・名前・会話 id は入れない（木にも入っていない）。
import { stagedOnGlobal } from "./staged-global";
import { MAP_TREE_APPLY, MAP_TREE_END, MAP_TREE_END_JA, type MapTreeNode } from "./map-tree-key";
import { mapTreeBestFrom, mapTreeNodeAt, MAP_TREE_OUT_OF_SCOPE, type MapTreeAt, type MapTreeNames, type MapTreeRead, type MapTreeWhere } from "./map-tree-read";

type Env = Record<string, string | undefined>;
/** スイッチ（既定 off・名前は呼び出しに直書き＝関所 stage-coverage が数える）。on の番だけ地図の文に逆算の道の1行を足す（route-map-extras） */
export const mapTreeRoutesLineOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOnGlobal("MAP_TREE_ROUTES_LINE", env);
/** 材料の印（道を足した番・値＝出した道の数） */
export const MAP_TREE_ROUTES_MARK = "map_tree_routes";
/** 道の数（統括役 12/28 13時台: 3 で始める・引数） */
export const MAP_TREE_ROUTES_K = 3;
/** 道の数の上限（k=5 の入る割合も同じ記録に並べる） */
export const MAP_TREE_ROUTES_K_MAX = 5;
/** 1行の上限（木の1行・駅の想定の1行と同じ） */
export const MAP_TREE_ROUTES_LINE_MAX = 300;
/** 根拠の頭（逆算の道:<出した道の数>:<木の節から出した数>:<申込まで道がある数>） */
export const MAP_TREE_ROUTES_EVIDENCE = "逆算の道:";

/** 候補の元: tree＝今の節（駅:場面・お客様の通）の次の駅の一番多い物・station＝駅の段の次の駅で埋めた物 */
export type MapTreeRouteSrc = "tree" | "station";
export type MapTreeRoute = {
  /** 1手先の駅（申込なら applying） */
  via: string;
  src: MapTreeRouteSrc;
  /** 元の節で via へ行った番・元の節の番・via へ行った会話 */
  n: number; of: number; convs: number;
  /** 元の節で via へ行った番のうち、実際に申込まで行った番（結末 won/applied） */
  reached: number;
  /** 元の節で via へ行った会話のうち、実際に申込まで行った会話（木に会話の数が無い古い晩は null） */
  reachedConvs: number | null;
  /** 今の駅 → via → … → 申込（網の一番太い道・道の無い候補は [今の駅, via]） */
  path: string[];
  /** 申込までの手数（via が申込なら 1・道の無い候補は null） */
  steps: number | null;
  /** via から申込までの網の割合の積（via が申込なら 1・道が無ければ null） */
  pPath: number | null;
};
export type MapTreeRoutes = {
  at: MapTreeAt;
  routes: MapTreeRoute[];
  /** 今の駅（駅の節）の番・会話と、実際に申込まで行った番・会話（入口の駅の割合を道と並べる・会話の数が無い古い木は null） */
  here: { station: string; n: number; convs: number; reached: number; reachedConvs: number | null };
};
export type MapTreeRoutesLine = { line: string; k: number; tree: number; toApply: number; ways: number };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** 節の次の駅（終わり＝失注・止まり・まだ は道でないので外す・申込は残す）を番の多い順（同じ番は駅の id の順） */
const firstSteps = (next: MapTreeNode["next"]): Array<[string, number]> =>
  Object.entries(next).filter(([k]) => !k.startsWith(MAP_TREE_END)).map(([k, v]): [string, number] => [k, v[0]]).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));

/**
 * 今の番から申込までの道を k 通り（純関数）。並べ方＝木の1つ目（今の節が駅より細かい時だけ・その節の次の駅の一番多い物）＋駅の段の次の駅で埋める（同じ駅は1つ）。
 * 道＝1手先の駅から網の一番太い道（map-tree-read.mapTreeBestFrom）。網に道の無い1手先は1手先で止める（steps・pPath null）。
 * 網の道が今の駅に戻る時もそのまま（実際の往復＝後退の枝も竹内さんのお客様の進み方）。
 * 駅が無い・申込から先・駅の厚い節が無い・候補が1つも無い時は null。k は 0〜MAP_TREE_ROUTES_K_MAX に丸める（0 は null）。
 * k の短い道は長い道の頭と同じ（同じ順で k 本で止める＝物差しは上限で1回作って頭を切る）
 */
export function mapTreeRoutesAt(t: MapTreeRead, at: MapTreeWhere, o: { k?: number } = {}): MapTreeRoutes | null {
  const hit = mapTreeNodeAt(t, at);
  if (!hit || MAP_TREE_OUT_OF_SCOPE.includes(hit.node.station)) return null;
  const st = t.nodes.get(hit.node.station);
  if (!st) return null;
  const kRaw = Number.isFinite(o.k) ? Math.floor(o.k as number) : MAP_TREE_ROUTES_K;
  const k = Math.min(MAP_TREE_ROUTES_K_MAX, Math.max(0, kRaw));
  const routes: MapTreeRoute[] = [];
  const add = (via: string, src: MapTreeRouteSrc, node: MapTreeNode) => {
    if (routes.length >= k || routes.some((r) => r.via === via)) return;
    const [n, reached, convs] = node.next[via];
    const b = via === MAP_TREE_APPLY ? null : mapTreeBestFrom(t, via);
    routes.push({
      via, src, n, of: node.n, convs, reached, reachedConvs: node.byConv ? node.byConv.next[via] ?? 0 : null,
      path: via === MAP_TREE_APPLY || !b ? [st.station, via] : [st.station, ...b.path],
      steps: via === MAP_TREE_APPLY ? 1 : b ? 1 + b.steps : null,
      pPath: via === MAP_TREE_APPLY ? 1 : b ? b.p : null,
    });
  };
  if (hit.node.depth > 1) {
    const tf = firstSteps(hit.node.next);
    if (tf.length) add(tf[0][0], "tree", hit.node);
  }
  for (const [via] of firstSteps(st.next)) add(via, "station", st);
  if (!routes.length) return null;
  return { at: hit, routes, here: { station: st.station, n: st.n, convs: st.convs, reached: st.reached, reachedConvs: st.byConv ? st.byConv.reached : null } };
}

const pc = (a: number, n: number) => (n > 0 ? Math.round((a / n) * 100) : 0);
const pc1 = (p: number) => Math.round(p * 1000) / 10;
const CIRCLED = ["①", "②", "③", "④", "⑤"];
const BASE_JA: Readonly<Record<number, string>> = { 1: "駅", 2: "この場面", 3: "この通" };
/** 実際に申込まで行った数（会話の数がある木は会話で・無い古い木は番で数えて「番」と書く） */
const reachedText = (reachedConvs: number | null, convs: number, reached: number, n: number) =>
  reachedConvs !== null ? `申込まで ${reachedConvs}会話 ${pc(reachedConvs, convs)}%` : `申込まで ${reached}番 ${pc(reached, n)}%`;

/**
 * 逆算の道の1行（純関数・数だけ・勧めない）。道ごとに: 1手先（元の節の次の割合・番と会話・そのうち実際に申込まで行った会話）→網の一番太い道（網の割合の積）。
 * 最後に今の駅の実際の申込の割合（入口の駅の割合を道の積と並べる＝太い道を高い見込みと読み違えない）。
 * withShare: false＝1手先の割合を出さない（同じ番に駅の想定の1行が次の駅の割合を出す時・同じ割合を2回並べない）。
 * 長すぎる時: 後ろの道から網の道を外す（1手先だけ）→ 後ろの道を落とす（1つは残す）。それでも長ければ null
 */
export function mapTreeRoutesLineOf(t: MapTreeRead, r: MapTreeRoutes | null, o: { names?: MapTreeNames; withShare?: boolean; maxLen?: number } = {}): MapTreeRoutesLine | null {
  if (!r || !r.routes.length) return null;
  const nmSt = (id: string) => MAP_TREE_END_JA[id] ?? (o.names?.station ? o.names.station(id) : Object.prototype.hasOwnProperty.call(t.names, id) ? t.names[id] : id);
  const base = (x: MapTreeRoute) => (x.src === "tree" ? BASE_JA[r.at.node.depth] ?? "駅" : "駅");
  const one = (x: MapTreeRoute, i: number, withWay: boolean) => {
    const share = o.withShare === false ? "" : `${base(x)}の次 ${pc(x.n, x.of)}%・`;
    const head = `${CIRCLED[i] ?? `${i + 1}.`}${nmSt(x.via)}へ（${share}${x.n}番/${x.convs}会話・${reachedText(x.reachedConvs, x.convs, x.reached, x.n)}）`;
    if (!withWay || x.via === MAP_TREE_APPLY) return head;
    return x.steps === null || x.pPath === null ? `${head}→網に申込への太い道なし` : `${head}→${x.path.slice(2).map(nmSt).join("→")}（網の割合の積 ${pc1(x.pPath)}%）`;
  };
  const head = "逆算の道（竹内さん本人の番・数だけ・どの道で進めるかはあなたが会話を読んで決める）: ";
  const h = r.here;
  const here = `｜今の駅（${nmSt(h.station)}）の${reachedText(h.reachedConvs, h.convs, h.reached, h.n)}（${h.reachedConvs !== null ? `${h.convs}会話` : `${h.n}番`}）`;
  const max = o.maxLen ?? MAP_TREE_ROUTES_LINE_MAX;
  let shown = r.routes.slice();
  let ways = shown.map(() => true);
  const build = () => `${head}${shown.map((x, i) => one(x, i, ways[i])).join("／")}${here}`;
  let line = build();
  for (let i = shown.length - 1; line.length > max && i >= 0; i--) { if (ways[i]) { ways[i] = false; line = build(); } }
  while (line.length > max && shown.length > 1) { shown = shown.slice(0, -1); ways = ways.slice(0, shown.length); line = build(); }
  if (line.length > max) return null;
  return {
    line, k: shown.length, tree: shown.filter((x) => x.src === "tree").length,
    toApply: shown.filter((x) => x.steps !== null).length, ways: shown.filter((x, i) => ways[i] && x.via !== MAP_TREE_APPLY && x.steps !== null).length,
  };
}

/** 1行の根拠（逆算の道:<出した道の数>:<木の節から出した数>:<申込まで道がある数>） */
export const mapTreeRoutesEvidenceOf = (l: Pick<MapTreeRoutesLine, "k" | "tree" | "toApply">): string => `${MAP_TREE_ROUTES_EVIDENCE}${l.k}:${l.tree}:${l.toApply}`;
/** 根拠 → 出した道の数（読めない時は 0＝材料の印にしない） */
export function mapTreeRoutesCountOf(evidence: string): number {
  if (!evidence.startsWith(MAP_TREE_ROUTES_EVIDENCE)) return 0;
  const k = Number(evidence.slice(MAP_TREE_ROUTES_EVIDENCE.length).split(":")[0]);
  return Number.isInteger(k) && k >= 1 && k <= MAP_TREE_ROUTES_K_MAX ? k : 0;
}

/**
 * 物差しの1つ（純関数・夜の数え・#2003 の決め①）: 候補の道の1手先に、実際の次の駅が入るか（hop1）と、1手先が当たった道の2手目が実際の2手先か（hop2）。
 * 2手目＝道の path[2]（網の一番太い道の次の駅・1手先が申込か道の無い候補は無し）。候補が無い番・次の駅の分からない番は null（数えない）
 */
export function mapTreeRoutesCoverOf(r: MapTreeRoutes | null, y1: string | null, y2: string | null): { hop1: boolean | null; hop2: boolean | null } {
  if (!r || !r.routes.length) return { hop1: null, hop2: null };
  const hop1 = y1 ? r.routes.some((x) => x.via === y1) : null;
  const hop2 = y1 && y2 ? r.routes.some((x) => x.via === y1 && x.path[2] === y2) : null;
  return { hop1, hop2 };
}
