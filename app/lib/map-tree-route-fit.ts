// app/lib/map-tree-route-fit.ts — 道の当てはめ（細分化した道の全部を、今の節の数で 当てはまりそう／少ない／数で外せる に分ける・純関数・LLM 0・DB 0・台帳 #2003）
//
// 2026-12-29 作業員W1（台帳 #2003・竹内さんの訂正 KB 5c06b451・流れの手5 3b3bacfb・d80d7667・P0 9eb6aa9c・統括役 12/29 19時台の OK「作る順は案のまま」）:
//   理解の書面（私の要約・全文は台帳 #2003 の next_step 12/29 19:21）:
//   ① 形: 手5「当てはめて判断する」＝分かれ道の全部（今の駅の次の駅の全部＝細分化した道）→ 道ごとに当てはまるか（繰り返し）→ 判断
//      （向かう先・当てはまる道・当てはまらない道と訳）が手6（返信か AIX か）と手7（文）に合流する。1本を選ぶ手ではない。
//      判断はブレイン（P0 9eb6aa9c・ブレインの欄は BRAIN_ROUTE_FIT＝この行の後の段）。ここ（数・L1）は道ごとの数の当てはまりと、確かに外せる道だけを出す。
//   ② 前提: 入口は駅があり申込より前で、木の今の節が読める時だけ（逆算の道と同じ・map-tree-read.mapTreeNodeAt）。
//      外すのは今の節（MAP_TREE_ROUTE_FIT_OUT_MIN_N 番以上）と親の段の両方で 0 の道だけ＝薄い節・駅の段だけの番からは外さない。
//      申込へ直に行く道は数だけでは外さない（少ない に留める・MAP_TREE_ROUTE_FIT_NEVER_OUT・統括役 12/29 20時台の決め＝下の線の数）。
//      終わり（失注・止まり・まだ）は道にしない（止まり・失注の割合だけ今の節に添える）。今の番の駅・場面・お客様の通で引く（前の番の読みで埋めない・G6）。
//   ③ 入れ物: 地図の包み（route-map-extras）の足した行。逆算の道の1行の代わりに出す（同じ道を2回並べない）。根拠「道の当てはめ:」・印 map_tree_routes_fit。
//   ④ 言い直し: 起こりうる道を細かく全部持ち、今のお客様に当てはまる物を手1〜3（会話・ブレインの読み・AIX-META）と手4（地図・木・ゴールの数）を
//      合わせてブレインが見極める。ここは手4 の数を道ごとに分けて渡すだけ（数の一番太い道を選ばない・勧めない）。
//   線（下見の数・手元の写し 1578行・会話を1つずつ外して木を作り直す・944番・LLM 0・DB 0）＝1つ抜きの数（後の時刻の行も札も入る＝甘い・#2098 の前の数え）:
//     （12/30 訂正・#2098）時刻をそろえた数（12/31 晩の数え直し・切りの時刻より前の行と札だけで木を作る・1019番・map-tree-routes-cover@5）:
//       当てはまりそう 75.9%（平均 3.35本・今の k=3 は 77.1%・素朴 77.0%＝当てはまりそうは k=3 より下）・数で外した道に入った 1.4%（0.44本）・20番以上なら 0.5%・
//       駅の道に無い 7.8%・申込へ直に外した 0%（181番）。線（割合 5%・10番）は下の甘い数で決めた＝決め直すなら時刻そろえの数で（#2003・#2098）。以下は前の1つ抜きの数:
//     当てはまりそう＝今の節の割合 5% 以上 → 実際の次の駅が入る 83.9%（平均 3.88本・今の k=3 は 82.8%・3.44本）。
//     数で外せる＝今の節（10番以上）と親の段の両方で 0（申込への道は除く）→ 外した道に実際の次の駅が入った 1.6%（平均 0.66本）。20番以上なら 0.4%（0.40本）。
//     申込への道も外していた時（決めの前）は 1.7%（0.72本）＝申込へ直に行った 185番のうち 1番（0.5%）を外し、申込への道を外した 51番のうち 1番（2%）が実際に申込へ直に。
//     決めの後は申込へ直に外した 0（夜の見張り quality_daily route:map_tree_routes_apply_out）。
//     ＝数だけでは k=3 と同じ。良くするのはブレインの判断（L2）と似た番（#2003 (c)・晩の数の後）。線は物差し（scripts/lib/map-tree-routes-cover.ts の fit）で見張る。
// テスト: app/lib/__tests__/map-tree-route-fit.test.ts
import { stagedOnGlobal } from "./staged-global";
import { MAP_TREE_APPLY, MAP_TREE_END, MAP_TREE_END_JA } from "./map-tree-key";
import { mapTreeNodeAt, MAP_TREE_OUT_OF_SCOPE, type MapTreeAt, type MapTreeNames, type MapTreeRead, type MapTreeWhere } from "./map-tree-read";
import { MAP_TREE_ROUTES_K, mapTreeThenOf, type MapTreeRouteThen } from "./map-tree-routes";

type Env = Record<string, string | undefined>;
/** スイッチ（既定 off・名前は呼び出しに直書き＝関所 stage-coverage が数える）。on の番は逆算の道の1行の代わりに道の当てはめの1行（route-map-extras） */
export const mapTreeRouteFitOn = (env: Env = typeof process !== "undefined" ? process.env : {}): boolean => stagedOnGlobal("MAP_TREE_ROUTES_FIT", env);
/** 材料の印（並べた道の数＝当てはまりそう・少ない・数で外せる の合計 1〜）。落とした時は map_tree_routes_fit_dropped（interest-leaf） */
export const MAP_TREE_ROUTE_FIT_MARK = "map_tree_routes_fit";
/** 根拠の頭（道の当てはめ:<当てはまりそう>:<少ない>:<数で外せる>:<今の節の段>:<詳しく書いた道>:<その次を書いた数>） */
export const MAP_TREE_ROUTE_FIT_EVIDENCE = "道の当てはめ:";
/** 当てはまりそうの線（今の節で via へ行った番 ÷ 今の節の番） */
export const MAP_TREE_ROUTE_FIT_SHARE = 0.05;
/** 数で外す線（今の節の番。親の段も 0 の時だけ外す） */
export const MAP_TREE_ROUTE_FIT_OUT_MIN_N = 10;
/**
 * 数だけでは外さない道（数で外す形でも 少ない に留める）。2026-12-29 20時台 統括役の決め（夜の物差し route:map_tree_routes_apply_out の数を見て）:
 * 「申込へ直に行く道は、数だけでは「外せる」にしないでください（「少ない」に留める）」。訳1: 線 10 だと数で外した 51番のうち 1番（2%）が実際に申込へ直に行った・
 * 線 20 なら外す番は 0＝外して得をする番がほとんど無い。訳2: 外し違えた時の損（申込を逃す）がどの道より大きい。ほかの道の外す線は今のまま
 */
export const MAP_TREE_ROUTE_FIT_NEVER_OUT: readonly string[] = [MAP_TREE_APPLY];
/** 詳しく書く道の上限（当てはまりそうの頭から・申込への1手は上限の外でも詳しく書く＝#2003 案1 と同じ考え）。残りの当てはまりそうは名前だけ */
export const MAP_TREE_ROUTE_FIT_DETAIL = MAP_TREE_ROUTES_K;
/** 少ない・数で外せる の名前の上限（超えた分は「ほか N」） */
export const MAP_TREE_ROUTE_FIT_NAMES = 4;
/** 1行の上限（字）。逆算の道と同じ（写しの 944番で測った長さは map_brain_reach_table.md の #2003） */
export const MAP_TREE_ROUTE_FIT_LINE_MAX = 350;

/** fit＝当てはまりそう（今の節の割合が線以上）・few＝少ない（線より下・薄い・今の節は 0 でも親の段にある・数で外さない道）・out＝数で外せる（今の節と親の段の両方で 0・申込への道は除く） */
export type MapTreeFitClass = "fit" | "few" | "out";
export type MapTreeFitPath = {
  /** 1手先の駅（申込なら applying） */
  via: string;
  cls: MapTreeFitClass;
  /** 今の節（一番細かい厚い節）で via へ行った番・今の節の番・via へ行った会話・そのうち実際に申込まで行った番（結末 won/applied） */
  n: number; of: number; convs: number; reached: number;
  /** 同じ・会話で数えた申込（木に会話の数が無い古い晩は null） */
  reachedConvs: number | null;
  /** 親の段（今の節が駅より細かい時だけ）で via へ行った番・親の段の番（今の節が駅の段なら null） */
  pn: number | null; pof: number | null;
  /** 駅の段で via へ行った番（少ない・数で外せる の並べ方） */
  sn: number;
  /** 1手先の駅の次に実際に一番多い駅（map-tree-routes.mapTreeThenOf・申込の道は null） */
  then: MapTreeRouteThen | null;
};
export type MapTreeRouteFit = {
  at: MapTreeAt;
  /** 当てはまりそう（今の節の番の多い順）→ 少ない（駅の段の番の多い順）→ 数で外せる（駅の段の番の多い順）・同じ番は駅の id の順 */
  paths: MapTreeFitPath[];
  /** 今の節の 止まり・失注 の番（まだ は入れない＝終わっていない） */
  stop: number;
  /** 今の駅（駅の節）の番・会話と、実際に申込まで行った番・会話（会話の数が無い古い木は null） */
  here: { station: string; n: number; convs: number; reached: number; reachedConvs: number | null };
};
/** neverOut＝数で外さない道（既定 MAP_TREE_ROUTE_FIT_NEVER_OUT）。替えるのは物差しで決めの前の形を数える時だけ（本番の呼び出しは渡さない） */
export type MapTreeRouteFitOpts = { share?: number; outMinN?: number; then?: boolean; neverOut?: readonly string[] };

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 道1本の分け方（純関数）。外すのは今の節が線以上の番で 0・親の段もあって 0 の時だけ（親の段が無い＝今の節が駅の段の時は外さない）・数で外さない道（申込）は外さない */
export function mapTreeRouteFitClassOf(p: Pick<MapTreeFitPath, "via" | "n" | "of" | "pn">, o: MapTreeRouteFitOpts = {}): MapTreeFitClass {
  const share = Number.isFinite(o.share) ? (o.share as number) : MAP_TREE_ROUTE_FIT_SHARE;
  const minN = Number.isFinite(o.outMinN) ? (o.outMinN as number) : MAP_TREE_ROUTE_FIT_OUT_MIN_N;
  const never = Array.isArray(o.neverOut) ? o.neverOut : MAP_TREE_ROUTE_FIT_NEVER_OUT;
  if (p.of > 0 && p.n > 0 && p.n / p.of >= share) return "fit";
  if (p.n === 0 && p.of >= minN && p.pn === 0 && !never.includes(p.via)) return "out";
  return "few";
}

/**
 * 今の番の道の当てはめ（純関数）。道＝今の駅（駅の節）の次の駅の全部（終わりは除く・申込は残す）＝細分化した道を k 本に絞らずに全部。
 * 道ごとに今の節（駅 → 駅:場面 → お客様の通 の一番細かい厚い節・mapTreeNodeAt）と親の段の数を付けて分ける（mapTreeRouteFitClassOf）。
 * 駅が無い・申込から先・駅の厚い節が無い・道が1つも無い時は null（逆算の道と同じ入口）
 */
export function mapTreeRouteFitAt(t: MapTreeRead, at: MapTreeWhere, o: MapTreeRouteFitOpts = {}): MapTreeRouteFit | null {
  const hit = mapTreeNodeAt(t, at);
  if (!hit || MAP_TREE_OUT_OF_SCOPE.includes(hit.node.station)) return null;
  const st = t.nodes.get(hit.node.station);
  if (!st) return null;
  const node = hit.node;
  const par = node.depth > 1 && node.parent ? t.nodes.get(node.parent) ?? null : null;
  const vias = Object.keys(st.next).filter((k) => !k.startsWith(MAP_TREE_END));
  if (!vias.length) return null;
  const paths: MapTreeFitPath[] = vias.map((via) => {
    const c = node.next[via];
    const pc0 = par ? par.next[via] : undefined;
    const base = { n: c ? c[0] : 0, of: node.n, pn: par ? (pc0 ? pc0[0] : 0) : null, pof: par ? par.n : null };
    return {
      via, cls: mapTreeRouteFitClassOf({ ...base, via }, o), ...base, convs: c ? c[2] : 0, reached: c ? c[1] : 0,
      reachedConvs: node.byConv ? node.byConv.next[via] ?? 0 : null, sn: st.next[via][0],
      then: o.then === false ? null : mapTreeThenOf(t, via),
    };
  });
  const rank: Record<MapTreeFitClass, number> = { fit: 0, few: 1, out: 2 };
  paths.sort((a, b) => rank[a.cls] - rank[b.cls] || (a.cls === "fit" ? b.n - a.n : b.sn - a.sn) || cmp(a.via, b.via));
  const stop = (node.next[`${MAP_TREE_END}stalled`]?.[0] ?? 0) + (node.next[`${MAP_TREE_END}lost`]?.[0] ?? 0);
  return { at: hit, paths, stop, here: { station: st.station, n: st.n, convs: st.convs, reached: st.reached, reachedConvs: st.byConv ? st.byConv.reached : null } };
}

/** 詳しく書く道（当てはまりそうの頭から上限まで＋上限の外の申込への1手〔当てはまりそうの時だけ〕）。物差しも同じ物を数える */
export function mapTreeRouteFitDetailOf(f: MapTreeRouteFit | null, k: number = MAP_TREE_ROUTE_FIT_DETAIL): MapTreeFitPath[] {
  if (!f) return [];
  const fit = f.paths.filter((x) => x.cls === "fit");
  const head = fit.slice(0, Math.max(0, Math.floor(Number.isFinite(k) ? k : MAP_TREE_ROUTE_FIT_DETAIL)));
  const ap = fit.find((x) => x.via === MAP_TREE_APPLY);
  return ap && !head.includes(ap) ? [...head, ap] : head;
}

/** 実際の次の駅（later[0]）がどこに入ったか（物差し・純関数）。none＝今の駅の道に無い（新しい道）・null＝当てはめが無い番か次の駅が分からない番 */
export function mapTreeRouteFitWhereOf(f: MapTreeRouteFit | null, y1: string | null | undefined): { cls: MapTreeFitClass | "none"; detail: boolean } | null {
  if (!f || !y1) return null;
  const p = f.paths.find((x) => x.via === y1);
  return { cls: p ? p.cls : "none", detail: !!p && mapTreeRouteFitDetailOf(f).includes(p) };
}

const pc = (a: number, n: number) => (n > 0 ? Math.round((a / n) * 100) : 0);
const CIRCLED = ["①", "②", "③", "④", "⑤", "⑥"];
const BASE_JA: Readonly<Record<number, string>> = { 1: "駅", 2: "この場面", 3: "この通" };
const reachedText = (reachedConvs: number | null, convs: number, reached: number, n: number) =>
  reachedConvs !== null ? `申込まで ${reachedConvs}会話 ${pc(reachedConvs, convs)}%` : `申込まで ${reached}番 ${pc(reached, n)}%`;

export type MapTreeRouteFitLine = {
  line: string;
  /** 並べた道の数（分けごと）・今の節の段・詳しく書いた道の数・その次を書いた数 */
  fit: number; few: number; out: number; depth: number; detail: number; then: number;
};

/**
 * 道の当てはめの1行（純関数・数だけ・勧めない・判断はブレイン）。
 * 今の節（段・番と会話・止まり・失注の割合）→ 当てはまりそう（詳しく書く道は 今の節の割合・申込まで・その次／残りは名前）→ 少ない（名前）→
 * 数で外せる（訳＝今の節と親の段の 0/番 を1回・名前）→ 今の駅の実際の申込の割合（逆算の道と同じ）。
 * withShare: false＝今の節の割合を書かない（同じ番に駅の想定の1行が次の駅の割合を出す時・#1964 の決め＝次の駅の割合の出どころは1つ）。
 * 長すぎる時: 後ろの道から「その次」を外す → 後ろの道から「申込まで」を外す → 詳しく書く道を後ろから名前だけにする（1つ目と申込への1手は残す）
 * → 少ない・数で外せる の名前を「N本」にする → 外す訳を外す。それでも長ければ null（行を出さない）
 */
export function mapTreeRouteFitLineOf(t: MapTreeRead, f: MapTreeRouteFit | null, o: { names?: MapTreeNames; withShare?: boolean; maxLen?: number; k?: number } = {}): MapTreeRouteFitLine | null {
  if (!f || !f.paths.length) return null;
  const nmSt = (id: string) => MAP_TREE_END_JA[id] ?? (o.names?.station ? o.names.station(id) : Object.prototype.hasOwnProperty.call(t.names, id) ? t.names[id] : id);
  const nd = f.at.node;
  const base = BASE_JA[nd.depth] ?? "駅";
  const pbase = BASE_JA[nd.depth - 1] ?? "駅";
  const fit = f.paths.filter((x) => x.cls === "fit"), few = f.paths.filter((x) => x.cls === "few"), out = f.paths.filter((x) => x.cls === "out");
  const det0 = mapTreeRouteFitDetailOf(f, o.k);
  let det = det0.slice();
  let thens = det.map(() => true), reached = det.map(() => true);
  let fewAsCount = false, outAsCount = false, outWhy = out.length > 0;
  const max = o.maxLen ?? MAP_TREE_ROUTE_FIT_LINE_MAX;
  const head = "道の当てはめ（竹内さん本人の番・数だけ・当てはまるかはあなたが会話と把握を読んで決める）: ";
  const nodeNote = [f.at.backoff ? "細かい段は本人の番が少ない" : "", f.stop > 0 ? `止まり・失注 ${pc(f.stop, nd.n)}%` : ""].filter(Boolean);
  const nodePart = `今の節＝${base} ${nd.n}番/${nd.convs}会話${nodeNote.length ? `（${nodeNote.join("・")}）` : ""}`;
  const h = f.here;
  const here = `｜今の駅（${nmSt(h.station)}）の${reachedText(h.reachedConvs, h.convs, h.reached, h.n)}（${h.reachedConvs !== null ? `${h.convs}会話` : `${h.n}番`}）`;
  const names = (xs: MapTreeFitPath[], asCount: boolean) => {
    if (asCount) return `${xs.length}本`;
    const shown = xs.slice(0, MAP_TREE_ROUTE_FIT_NAMES).map((x) => nmSt(x.via)).join("・");
    return xs.length > MAP_TREE_ROUTE_FIT_NAMES ? `${shown} ほか${xs.length - MAP_TREE_ROUTE_FIT_NAMES}` : shown;
  };
  const thenShown = (x: MapTreeFitPath, i: number) => thens[i] && x.via !== MAP_TREE_APPLY && !!x.then;
  const one = (x: MapTreeFitPath, i: number) => {
    const parts: string[] = [];
    if (o.withShare !== false) parts.push(`${pc(x.n, x.of)}%`);
    if (x.via !== MAP_TREE_APPLY && reached[i]) parts.push(reachedText(x.reachedConvs, x.convs, x.reached, x.n));
    if (thenShown(x, i) && x.then) parts.push(`その次 ${nmSt(x.then.station)} ${pc(x.then.n, x.then.of)}%`);
    return `${CIRCLED[i] ?? `${i + 1}.`}${nmSt(x.via)}へ${parts.length ? `（${parts.join("・")}）` : ""}`;
  };
  const build = () => {
    const rest = fit.filter((x) => !det.includes(x));
    const fitPart = fit.length ? `／当てはまりそう ${det.map(one).join("")}${rest.length ? `${det.length ? "・ほかに " : ""}${rest.map((x) => nmSt(x.via)).join("・")}` : ""}` : "／当てはまりそう なし";
    const fewPart = few.length ? `／少ない: ${names(few, fewAsCount)}` : "";
    const outPart = out.length ? `／数で外せる${outWhy ? `（${base} 0/${nd.n}${out[0].pof !== null ? `・${pbase} 0/${out[0].pof}` : ""}）` : ""}: ${names(out, outAsCount)}` : "";
    return `${head}${nodePart}${fitPart}${fewPart}${outPart}${here}`;
  };
  let line = build();
  for (let i = det.length - 1; line.length > max && i >= 0; i--) { if (thens[i]) { thens[i] = false; line = build(); } }
  for (let i = det.length - 1; line.length > max && i >= 0; i--) { if (reached[i]) { reached[i] = false; line = build(); } }
  for (;;) {
    if (line.length <= max) break;
    let i = det.length - 1;
    while (i > 0 && det[i].via === MAP_TREE_APPLY) i--;
    if (i <= 0) break;
    det = det.filter((_, j) => j !== i); thens = thens.filter((_, j) => j !== i); reached = reached.filter((_, j) => j !== i);
    line = build();
  }
  if (line.length > max && few.length) { fewAsCount = true; line = build(); }
  if (line.length > max && out.length) { outAsCount = true; line = build(); }
  if (line.length > max && outWhy) { outWhy = false; line = build(); }
  if (line.length > max) return null;
  return {
    line, fit: fit.length, few: few.length, out: out.length, depth: nd.depth, detail: det.length,
    then: det.filter((x, i) => thenShown(x, i)).length,
  };
}

/** 1行の根拠（道の当てはめ:<当てはまりそう>:<少ない>:<数で外せる>:<今の節の段>:<詳しく書いた道>:<その次を書いた数>） */
export const mapTreeRouteFitEvidenceOf = (l: Pick<MapTreeRouteFitLine, "fit" | "few" | "out" | "depth" | "detail" | "then">): string =>
  `${MAP_TREE_ROUTE_FIT_EVIDENCE}${l.fit}:${l.few}:${l.out}:${l.depth}:${l.detail}:${l.then}`;

/** 根拠 → 並べた道の数（当てはまりそう＋少ない＋数で外せる・1 以上）。読めない時は 0（材料の印にしない） */
export function mapTreeRouteFitCountOf(evidence: string): number {
  if (!evidence.startsWith(MAP_TREE_ROUTE_FIT_EVIDENCE)) return 0;
  const p = evidence.slice(MAP_TREE_ROUTE_FIT_EVIDENCE.length).split(":").map(Number);
  if (p.length < 3 || p.slice(0, 3).some((x) => !Number.isInteger(x) || x < 0)) return 0;
  const n = p[0] + p[1] + p[2];
  return n >= 1 ? n : 0;
}
