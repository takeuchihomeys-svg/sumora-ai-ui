// app/lib/map-tree-routes.ts — 逆算の道を何通りか並べる（純関数・LLM 0・DB 0・台帳 #2003・読むのは map-tree-key と map-tree-read だけ）
//
// 2026-12-28 作業員W1（台帳 #2003・柱4 地図の土台・KB b4b99aa9・d80d7667・fb3df722・P0 9eb6aa9c・理解の書面は台帳 #2003 の next_step）:
//   私の要約（竹内さん 12/28 11時台の決め b4b99aa9）: 逆算は道を何通りか想定し、その中で申込に一番近い道をブレインが選ぶ（決まった1本の道で先を読まない）。
//   統括役 12/28 13時台の決め（私の要約）: ① k は 3 で始める（引数・k=5 の入る割合も同じ記録に並べる）② 並べ方は「木の1つ目＋駅の段で埋める」
//     ③ RAG の似た番（#1890）の2手先の候補に入る割合は #2003 の中で W1 が測る（夜の物差し）④ 道は駅ごとの実際の申込の割合と並べて出す
//     （入口の駅の 2% を読み違えない・#2004 ④ の②で木の1行からは道を外した）。
//   統括役 12/28 16時台の OK（私の要約）: スイッチ MAP_TREE_ROUTES_LINE（既定 off）・つなぐのは route-map-extras の1行だけ（brain-core は触らない）・
//     会話ごとの申込の数は表の列にせず晩の json と quality_daily の detail に（MapTreeNode.byConv）。
//   2026-12-28 作業員W1（竹内さんの OK 問い 5a11a98c「足す（オススメ）」・KB 008d55cd）: DB の正本は表 map_tree_nodes の列 by_conv。列に書けた晩は map-tree-server が列から
//     節に付ける（ここは節の byConv を読むだけ＝置き場が変わっても1字も変わらない・試験 map-tree-routes.test.ts）。
//   形＝分かれ道（候補は決定論で作り、どの道で進めるかを選ぶのはブレイン）。どの道も 申込 か 1手先で止める（網に申込への太い道が無い候補）で終わる。
//   ここで作るのは地図の数の側（#2004 の木の節の次の駅＋駅の段・網の一番太い道）。似た番の後の流れ（#1890）の候補は今夜の数の後に並べ方を決める。
//   数は全部、竹内さん本人の番（木の厚い節だけ・map-tree-read.mapTreeOf）。道の数と網の割合は番で数え、実際に申込まで行った割合は会話で数える
//   （木に会話の数 byConv がある晩・無い古い木は番で数えて「番」と書く）。お客様の言葉・名前・会話 id は入れない（木にも入っていない）。
//   統括役 12/28 17時台の決め（地図の案1・2 を採る・私の要約）: k=3 はそのまま。
//     案1＝駅に申込への枝がある時は、k 本に申込が無くても申込への1手の道を k の外に必ず並べる（src apply・1行を縮める時も最後まで残す）。
//     案2＝道ごとに、1手先の駅の次に実際に一番多い駅も並べる（then・網の一番太い道の2手目は申込に寄るので、実際の2手先と並べる）。
//     前後の数（会話を1つずつ外す・1578行の写し・LLM 0・DB 0）は memory/map_brain_reach_table.md の #2003 の所。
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
/** 1行の上限。12/28 16時台は木の1行・駅の想定の1行と同じ 300。案1・案2 で長くなった（写しの 944番で 中央 270・9割 335・最大 341字・
 *  300 だと 432番で「その次」を外して1行に出る2手先が 52.8%→39.5% に落ちる）＝350（縮めない）。駅の想定と同じ番は1手先の割合を外して最大 308字 */
export const MAP_TREE_ROUTES_LINE_MAX = 350;
/** 根拠の頭（逆算の道:<出した道の数>:<木の節から出した数>:<申込まで道がある数>） */
export const MAP_TREE_ROUTES_EVIDENCE = "逆算の道:";

/** 候補の元: tree＝今の節（駅:場面・お客様の通）の次の駅の一番多い物・station＝駅の段の次の駅で埋めた物・
 *  apply＝駅に申込への枝があるのに k 本に申込が無い時、k の外に足した申込への1手（#2003 案1） */
export type MapTreeRouteSrc = "tree" | "station" | "apply";
/** 1手先の駅の次に実際に一番多い駅（駅の段・どこから来たかは問わない・終わりは除く・#2003 案2）。n＝その駅へ行った番・of＝1手先の駅の番 */
export type MapTreeRouteThen = { station: string; n: number; of: number };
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
  /** 1手先の駅の次に実際に一番多い駅（via が申込・via の駅の厚い節が無い・次が終わりだけ・then を作らない時は null） */
  then: MapTreeRouteThen | null;
};
export type MapTreeRoutes = {
  at: MapTreeAt;
  routes: MapTreeRoute[];
  /** 今の駅（駅の節）の番・会話と、実際に申込まで行った番・会話（入口の駅の割合を道と並べる・会話の数が無い古い木は null） */
  here: { station: string; n: number; convs: number; reached: number; reachedConvs: number | null };
};
/** k＝出した道の数（k の外の申込の1手も入る）・tree＝木の節から出した数・toApply＝申込まで道がある数・ways＝網の道を書いた数・
 *  apply＝k の外の申込の1手を出した数（0／1）・then＝その次（1手先の駅の次に一番多い駅）を書いた数 */
export type MapTreeRoutesLine = { line: string; k: number; tree: number; toApply: number; ways: number; apply: number; then: number };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** 節の次の駅（終わり＝失注・止まり・まだ は道でないので外す・申込は残す）を番の多い順（同じ番は駅の id の順） */
const firstSteps = (next: MapTreeNode["next"]): Array<[string, number]> =>
  Object.entries(next).filter(([k]) => !k.startsWith(MAP_TREE_END)).map(([k, v]): [string, number] => [k, v[0]]).sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]));

/**
 * 1手先の駅の次に実際に一番多い駅（その駅の節の次の駅・終わりは除く・どこから来たかは問わない駅の段・#2003 案2）。
 * 申込・駅の節が無い・次が終わりだけの時は null。逆算の道（mapTreeRoutesAt）と道の当てはめ（map-tree-route-fit.ts）の「その次」の1つの出どころ（2026-12-29 #2003 で外に出した・中身は同じ）
 */
export function mapTreeThenOf(t: MapTreeRead, via: string): MapTreeRouteThen | null {
  if (via === MAP_TREE_APPLY) return null;
  const vn = t.nodes.get(via);
  const f = vn ? firstSteps(vn.next) : [];
  return vn && f.length ? { station: f[0][0], n: f[0][1], of: vn.n } : null;
}

/**
 * 今の番から申込までの道を k 通り（純関数）。並べ方＝木の1つ目（今の節が駅より細かい時だけ・その節の次の駅の一番多い物）＋駅の段の次の駅で埋める（同じ駅は1つ）。
 * 道＝1手先の駅から網の一番太い道（map-tree-read.mapTreeBestFrom）。網に道の無い1手先は1手先で止める（steps・pPath null）。
 * 網の道が今の駅に戻る時もそのまま（実際の往復＝後退の枝も竹内さんのお客様の進み方）。
 * 駅が無い・申込から先・駅の厚い節が無い・候補が1つも無い時は null。k は 0〜MAP_TREE_ROUTES_K_MAX に丸める（0 は null）。
 * 案1（apply・既定 true）: 駅に申込への枝があるのに k 本に申込が無い時は、申込への1手を k の外に1つ足す（道は k＋1 まで）。
 * 案2（then・既定 true）: 道ごとに、1手先の駅の次に実際に一番多い駅（via の駅の節の次の駅・終わりは除く）を持たせる。
 * apply・then を false にすると 12/28 16時台（9ef1c3ace）の道と同じ（物差しの前後の比べに使う）。
 * k の短い道は長い道の頭と同じ（同じ順で k 本で止める）。k の外の申込の1手は k ごとに変わる（物差しは k ごとに作る）
 */
export function mapTreeRoutesAt(t: MapTreeRead, at: MapTreeWhere, o: { k?: number; apply?: boolean; then?: boolean } = {}): MapTreeRoutes | null {
  const hit = mapTreeNodeAt(t, at);
  if (!hit || MAP_TREE_OUT_OF_SCOPE.includes(hit.node.station)) return null;
  const st = t.nodes.get(hit.node.station);
  if (!st) return null;
  const kRaw = Number.isFinite(o.k) ? Math.floor(o.k as number) : MAP_TREE_ROUTES_K;
  const k = Math.min(MAP_TREE_ROUTES_K_MAX, Math.max(0, kRaw));
  const routes: MapTreeRoute[] = [];
  const thenOf = (via: string): MapTreeRouteThen | null => (o.then === false ? null : mapTreeThenOf(t, via));
  const push = (via: string, src: MapTreeRouteSrc, node: MapTreeNode) => {
    const [n, reached, convs] = node.next[via];
    const b = via === MAP_TREE_APPLY ? null : mapTreeBestFrom(t, via);
    routes.push({
      via, src, n, of: node.n, convs, reached, reachedConvs: node.byConv ? node.byConv.next[via] ?? 0 : null,
      path: via === MAP_TREE_APPLY || !b ? [st.station, via] : [st.station, ...b.path],
      steps: via === MAP_TREE_APPLY ? 1 : b ? 1 + b.steps : null,
      pPath: via === MAP_TREE_APPLY ? 1 : b ? b.p : null,
      then: thenOf(via),
    });
  };
  const add = (via: string, src: MapTreeRouteSrc, node: MapTreeNode) => {
    if (routes.length >= k || routes.some((r) => r.via === via)) return;
    push(via, src, node);
  };
  if (hit.node.depth > 1) {
    const tf = firstSteps(hit.node.next);
    if (tf.length) add(tf[0][0], "tree", hit.node);
  }
  for (const [via] of firstSteps(st.next)) add(via, "station", st);
  if (o.apply !== false && routes.length && st.next[MAP_TREE_APPLY] && !routes.some((r) => r.via === MAP_TREE_APPLY)) push(MAP_TREE_APPLY, "apply", st);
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
 * 逆算の道の1行（純関数・数だけ・勧めない）。道ごとに: 1手先（元の節の次の割合・番と会話・そのうち実際に申込まで行った会話・
 * 「その次」＝1手先の駅の次に実際に一番多い駅＝案2・網の道の2手目と同じ駅なら書かない）→網の一番太い道（網の割合の積）。
 * k の外の申込の1手（案1）は最後の番号で並べる。
 * 最後に今の駅の実際の申込の割合（入口の駅の割合を道の積と並べる＝太い道を高い見込みと読み違えない）。
 * withShare: false＝1手先の割合を出さない（同じ番に駅の想定の1行が次の駅の割合を出す時・同じ割合を2回並べない）。
 * 長すぎる時: 後ろの道から「その次」を外す → 後ろの道から網の道を外す（1手先だけ）→ 後ろの道を落とす（1つ目と k の外の申込の1手は残す）
 * → k の外の申込の1手を落とす。それでも長ければ null
 */
export function mapTreeRoutesLineOf(t: MapTreeRead, r: MapTreeRoutes | null, o: { names?: MapTreeNames; withShare?: boolean; maxLen?: number } = {}): MapTreeRoutesLine | null {
  if (!r || !r.routes.length) return null;
  const nmSt = (id: string) => MAP_TREE_END_JA[id] ?? (o.names?.station ? o.names.station(id) : Object.prototype.hasOwnProperty.call(t.names, id) ? t.names[id] : id);
  const base = (x: MapTreeRoute) => (x.src === "tree" ? BASE_JA[r.at.node.depth] ?? "駅" : "駅");
  /** その次（案2）を書くか: then があり、網の道を書く時は網の2手目と違う駅の時だけ */
  const thenShown = (x: MapTreeRoute, withWay: boolean) => !!x.then && !(withWay && x.steps !== null && x.path[2] === x.then.station);
  const one = (x: MapTreeRoute, i: number, withWay: boolean, withThen: boolean) => {
    const share = o.withShare === false ? "" : `${base(x)}の次 ${pc(x.n, x.of)}%・`;
    const then = x.via !== MAP_TREE_APPLY && withThen && x.then && thenShown(x, withWay) ? `・その次 ${nmSt(x.then.station)} ${pc(x.then.n, x.then.of)}%` : "";
    const head = `${CIRCLED[i] ?? `${i + 1}.`}${nmSt(x.via)}へ（${share}${x.n}番/${x.convs}会話・${reachedText(x.reachedConvs, x.convs, x.reached, x.n)}${then}）`;
    if (x.via === MAP_TREE_APPLY || !withWay) return head;
    return x.steps === null || x.pPath === null ? `${head}→網に申込への太い道なし` : `${head}→${x.path.slice(2).map(nmSt).join("→")}（網の割合の積 ${pc1(x.pPath)}%）`;
  };
  const head = "逆算の道（竹内さん本人の番・数だけ・どの道で進めるかはあなたが会話を読んで決める）: ";
  const h = r.here;
  const here = `｜今の駅（${nmSt(h.station)}）の${reachedText(h.reachedConvs, h.convs, h.reached, h.n)}（${h.reachedConvs !== null ? `${h.convs}会話` : `${h.n}番`}）`;
  const max = o.maxLen ?? MAP_TREE_ROUTES_LINE_MAX;
  let shown = r.routes.slice();
  let ways = shown.map(() => true);
  let thens = shown.map(() => true);
  const build = () => `${head}${shown.map((x, i) => one(x, i, ways[i], thens[i])).join("／")}${here}`;
  let line = build();
  for (let i = shown.length - 1; line.length > max && i >= 0; i--) { if (thens[i]) { thens[i] = false; line = build(); } }
  for (let i = shown.length - 1; line.length > max && i >= 0; i--) { if (ways[i]) { ways[i] = false; line = build(); } }
  const dropAt = (i: number) => { shown = shown.filter((_, j) => j !== i); ways = ways.filter((_, j) => j !== i); thens = thens.filter((_, j) => j !== i); line = build(); };
  for (;;) {
    if (line.length <= max) break;
    let i = shown.length - 1;
    while (i > 0 && shown[i].src === "apply") i--;
    if (i > 0) { dropAt(i); continue; }
    const ap = shown.findIndex((x, j) => j > 0 && x.src === "apply");
    if (ap > 0) { dropAt(ap); continue; }
    break;
  }
  if (line.length > max) return null;
  return {
    line, k: shown.length, tree: shown.filter((x) => x.src === "tree").length,
    toApply: shown.filter((x) => x.steps !== null).length, ways: shown.filter((x, i) => ways[i] && x.via !== MAP_TREE_APPLY && x.steps !== null).length,
    apply: shown.filter((x) => x.src === "apply").length, then: shown.filter((x, i) => thens[i] && x.via !== MAP_TREE_APPLY && thenShown(x, ways[i])).length,
  };
}

/** 1行の根拠（逆算の道:<出した道の数>:<木の節から出した数>:<申込まで道がある数>:<k の外の申込の1手>:<その次を書いた数>） */
export const mapTreeRoutesEvidenceOf = (l: Pick<MapTreeRoutesLine, "k" | "tree" | "toApply"> & Partial<Pick<MapTreeRoutesLine, "apply" | "then">>): string =>
  `${MAP_TREE_ROUTES_EVIDENCE}${l.k}:${l.tree}:${l.toApply}:${l.apply ?? 0}:${l.then ?? 0}`;
/** 根拠 → 出した道の数（読めない時は 0＝材料の印にしない）。k の外の申込の1手があるので上限は MAP_TREE_ROUTES_K_MAX＋1 */
export function mapTreeRoutesCountOf(evidence: string): number {
  if (!evidence.startsWith(MAP_TREE_ROUTES_EVIDENCE)) return 0;
  const k = Number(evidence.slice(MAP_TREE_ROUTES_EVIDENCE.length).split(":")[0]);
  return Number.isInteger(k) && k >= 1 && k <= MAP_TREE_ROUTES_K_MAX + 1 ? k : 0;
}

/** 道の2手目の候補（網の一番太い道の2手目と、1手先の駅の次に実際に一番多い駅・同じ駅は1つ） */
export function mapTreeRouteSecondsOf(x: Pick<MapTreeRoute, "path" | "then">): string[] {
  const out: string[] = [];
  if (x.path[2]) out.push(x.path[2]);
  if (x.then && !out.includes(x.then.station)) out.push(x.then.station);
  return out;
}

/**
 * 物差しの1つ（純関数・夜の数え・#2003 の決め①）: 候補の道の1手先に、実際の次の駅が入るか（hop1）と、1手先が当たった道の2手目が実際の2手先か（hop2）。
 * 2手目＝道の path[2]（網の一番太い道の次の駅）と then（1手先の駅の次に実際に一番多い駅・案2）。1手先が申込の道は2手目が無い。
 * 候補が無い番・次の駅の分からない番は null（数えない）
 */
export function mapTreeRoutesCoverOf(r: MapTreeRoutes | null, y1: string | null, y2: string | null): { hop1: boolean | null; hop2: boolean | null } {
  if (!r || !r.routes.length) return { hop1: null, hop2: null };
  const hop1 = y1 ? r.routes.some((x) => x.via === y1) : null;
  const hop2 = y1 && y2 ? r.routes.some((x) => x.via === y1 && mapTreeRouteSecondsOf(x).includes(y2)) : null;
  return { hop1, hop2 };
}
