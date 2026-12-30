// app/lib/brain-route-fit.ts — ブレインが道ごとに当てはまるかを判断する候補（#2003 L2 の1段目・純関数・LLM 0・DB 0）
//
// 2026-12-30 作業員W1（台帳 #2003 L2・書面 v3＝統括役 12/30 1時台の決めの形・KB 5c06b451・3b3bacfb の手5・d80d7667・P0 9eb6aa9c・竹内さんへの問い c3cdbbce）:
//   理解の書面（私の要約・全文は台帳 #2003 の next_step と書面 v3）:
//   ① 形: 手5 の中を 当てはめ（L1＝map-tree-route-fit の数の類）→ 候補（ここ）→ 判断（ブレイン・スイッチ BRAIN_ROUTE_FIT・後の段）の順に行う。
//      中身は候補の道を1本ずつ見る繰り返し。出口は手6（返信か AIX か）と手7（文）に合流する。手5 は分かれ道ではない（候補が無い番は今のまま手6 へ）。
//   ② 前提: 入口は L1 と同じ（駅があり申込より前・木の今の節が読める番）。木の道が無い番（駅が無い・木の無い早い番・申込から先）は null＝off と1字も同じ。
//      候補＝木の頭（逆算の道の並び・mapTreeRoutesAt の k＝上限−1・apply と then は false）＋同じ駅の似た番の頭1（木の頭に無い道の時だけ足す）。
//      木の頭は L1 が数で外せるとした道でも残す。数で外すのは候補の外の道だけ（L1 の out・申込への道は L1 が外さない＝MAP_TREE_ROUTE_FIT_NEVER_OUT）。
//      似た番は広さの補いだけ（外す判断には使わない）。似た番の札（1手先）は、数える番より前に分かった物だけ
//      （分かった時刻＝行の時刻＋direction_detail.later の d 日・0.1 日刻み・d が数でない札は分かっていない扱い・表の next_at は使わない）。
//      木の行にも同じ条件を当てる時は brainRouteKnownLaterOf（夜の数えと試験の材料用。本番の木は前の晩に作るので、札は数える番より前に分かった物だけになる）。
//   ③ 入れ物: ここは候補と候補の外の分けだけを返す（行・答えの欄・meta・digest は後の段）。上限は BRAIN_ROUTE_FIT_MAX の1つ
//      （問い c3cdbbce の答えで変わるのはこの値だけ・木の頭はその −1 本）。
//   ④ 言い直し（私の要約）: 道は細分化して何通りも持ち、1本を選ばない。今のお客様に当てはまるかを道ごとに訳と一緒に判断し、手6・手7 につなぐ。
//      全部の道が当てはまるわけではない。ブレインが道ごとに判断するのは候補の最大5本まで・残りは数の類だけ（ここを c3cdbbce で聞いている）。
//   数（12/30 01:26 の数え・941番・時刻をそろえた木・札の時刻も前の物だけ・LLM 0）: 候補に実際の1手先が入る 81.3%（765）・平均 3.77本・最大5・
//     似た番の頭1 を足した番 3.6%・候補の外で数で外した道に実際の1手先があった 0.9%（平均 0.38本）。
//     ただし 01:26 の数えは、木の無い早い番（42）でも似た番の頭1 だけを候補にしていた。ここは書面 ② の通り木の無い番は null（晩の数えで差を出す）。
// テスト: app/lib/__tests__/brain-route-fit.test.ts
import { MAP_TREE_END } from "./map-tree-key";
import type { MapTreeRead, MapTreeWhere } from "./map-tree-read";
import { MAP_TREE_ROUTES_K_MAX, mapTreeRoutesAt, type MapTreeRoutes } from "./map-tree-routes";
import { mapTreeRouteFitAt, type MapTreeFitClass, type MapTreeRouteFit } from "./map-tree-route-fit";

/** 候補の上限（木の頭＋似た番の頭1・竹内さんへの問い c3cdbbce の答えで変わるのはこの値だけ） */
export const BRAIN_ROUTE_FIT_MAX = 5;
const DAY_MS = 86_400_000;

const maxOf = (max: number | undefined): number => (typeof max === "number" && Number.isFinite(max) ? Math.max(1, Math.floor(max)) : BRAIN_ROUTE_FIT_MAX);
/** 木の頭の本数＝上限−1（似た番の頭1 の分を空ける）。1 より少なくしない・逆算の道の上限 MAP_TREE_ROUTES_K_MAX で止める */
export const brainRouteFitTreeKOf = (max?: number): number => Math.min(MAP_TREE_ROUTES_K_MAX, Math.max(1, maxOf(max) - 1));

/** 札が分かった時刻（行の時刻＋d 日）。行の時刻が読めない・d が数でない時は null（分かっていない扱い） */
export function brainRouteLabelAtOf(rowAtMs: number | null | undefined, d: unknown): number | null {
  if (typeof rowAtMs !== "number" || !Number.isFinite(rowAtMs)) return null;
  return typeof d === "number" && Number.isFinite(d) ? rowAtMs + d * DAY_MS : null;
}

type LaterEntry = { n?: unknown; d?: unknown } | null | undefined;
/**
 * 行の札（direction_detail.later・1手先・2手先…）のうち、beforeMs より前に分かった頭（純関数・夜の数えと試験の材料で木の行に当てる）。
 * 名前の無い札は飛ばす（木の行の later と同じ並び）。分かっていない札が出たらそこで止める。cut＝落とした札がある（呼ぶ側は結末を まだ にする）
 */
export function brainRouteKnownLaterOf(rowAtMs: number | null | undefined, later: unknown, beforeMs: number): { later: string[]; cut: boolean } {
  const all = (Array.isArray(later) ? (later as LaterEntry[]) : []).filter((x): x is { n: string; d?: unknown } => !!x && typeof x.n === "string" && x.n !== "");
  const out: string[] = [];
  for (const x of all) {
    const at = brainRouteLabelAtOf(rowAtMs, x.d);
    if (at === null || !(at < beforeMs)) break;
    out.push(x.n);
  }
  return { later: out, cut: out.length < all.length };
}

/** 似た番の1行（近い番の表の行から・会話 id・お客様・本文は持たない） */
export type BrainRouteSimilarRow = {
  /** その番の駅（route_node） */
  station: string | null;
  /** 実際に変わった次の駅（direction_detail.later[0].n） */
  next: string | null;
  /** 次の駅が分かった時刻（行の時刻＋later[0].d 日・分からない時は null） */
  nextAtMs: number | null;
};
/** 近い番の表の行（route_node・turn_at・later＝direction_detail->later）→ 似た番の1行（純関数） */
export function brainRouteSimilarRowOf(r: { route_node?: string | null; turn_at?: string | null; later?: unknown }): BrainRouteSimilarRow {
  const l0 = Array.isArray(r.later) ? (r.later[0] as LaterEntry) : undefined;
  const next = l0 && typeof l0.n === "string" && l0.n !== "" ? l0.n : null;
  const at = typeof r.turn_at === "string" ? Date.parse(r.turn_at) : NaN;
  return {
    station: typeof r.route_node === "string" && r.route_node !== "" ? r.route_node : null,
    next,
    nextAtMs: next ? brainRouteLabelAtOf(Number.isFinite(at) ? at : null, l0?.d) : null,
  };
}

/** 似た番の頭1（via＝次の駅・n＝そこへ行った似た番・of＝札が分かった同じ駅の似た番） */
export type BrainRouteSimilarHead = { via: string; n: number; of: number };
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * 似た番の頭1（純関数）: 今の駅と同じ駅の似た番のうち、札が beforeMs より前に分かった物の次の駅を数え、番の多い順（同じ番は駅の id の順）の1つ目。
 * 終わり（失注・止まり）は道でないので数えない。駅が無い・1つも無い時は null。引く条件（前の時刻・別の会話・別のお客様・近さ）は読む側で済ませて渡す
 */
export function brainRouteSimilarHeadOf(rows: readonly BrainRouteSimilarRow[], station: string | null | undefined, beforeMs: number): BrainRouteSimilarHead | null {
  const st = typeof station === "string" ? station.trim() : "";
  if (!st || !Number.isFinite(beforeMs)) return null;
  const m = new Map<string, number>();
  let of = 0;
  for (const r of rows) {
    if (r.station !== st || !r.next || r.next.startsWith(MAP_TREE_END) || r.nextAtMs === null || !(r.nextAtMs < beforeMs)) continue;
    m.set(r.next, (m.get(r.next) ?? 0) + 1);
    of++;
  }
  const top = [...m.entries()].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0]))[0];
  return top ? { via: top[0], n: top[1], of } : null;
}

/** tree＝木の頭（逆算の道の並び）・similar＝似た番の頭1（木の頭に無い道の時だけ） */
export type BrainRouteCandSrc = "tree" | "similar";
export type BrainRouteCand = {
  via: string;
  src: BrainRouteCandSrc;
  /** L1 の数の類（当てはめの道に無い＝今の駅から竹内さん本人の番で行った事の無い道・当てはめが無い時は null） */
  cls: MapTreeFitClass | null;
};
export type BrainRouteCands = {
  /** ブレインが道ごとに判断する道（木の頭の順 → 似た番の頭1・最大 上限 本） */
  cands: BrainRouteCand[];
  /** 候補の外で数で外す道（L1 の out の並び） */
  out: string[];
  /** 候補の外で数の類だけの道（L1 の 当てはまりそう・少ない の並び） */
  rest: string[];
  /** 似た番の頭1（木の頭と同じ道の時も持つ・足したかは cands の src で分かる） */
  similar: BrainRouteSimilarHead | null;
  /** 木の頭のうち L1 が数で外せるとした道（外さずに残した数・物差し） */
  keptOut: number;
};

/**
 * 判断する道の候補（純関数）。木の頭＝routes の頭から 上限−1 本（routes は mapTreeRoutesAt の k＝上限−1・apply と then は false で作る＝brainRouteCandsAt）。
 * 似た番の頭1 は木の頭に無い道の時だけ足す（上限まで）。木の頭は L1 が数で外せるとした道でも残す。
 * 候補の外の道は L1 の類で 外す（out）／数の類だけ（rest）に分ける。木の道が無い番は null（候補を作らない＝off と同じ）
 */
export function brainRouteCandsOf(routes: MapTreeRoutes | null, fit: MapTreeRouteFit | null, similar: BrainRouteSimilarHead | null, o: { max?: number } = {}): BrainRouteCands | null {
  if (!routes || !routes.routes.length) return null;
  const max = maxOf(o.max);
  const treeK = brainRouteFitTreeKOf(max);
  const clsOf = (via: string): MapTreeFitClass | null => fit?.paths.find((p) => p.via === via)?.cls ?? null;
  const cands: BrainRouteCand[] = [];
  for (const r of routes.routes) {
    if (cands.length >= treeK) break;
    if (!cands.some((c) => c.via === r.via)) cands.push({ via: r.via, src: "tree", cls: clsOf(r.via) });
  }
  if (similar && cands.length < max && !cands.some((c) => c.via === similar.via)) cands.push({ via: similar.via, src: "similar", cls: clsOf(similar.via) });
  const inCands = new Set(cands.map((c) => c.via));
  const outside = fit ? fit.paths.filter((p) => !inCands.has(p.via)) : [];
  return {
    cands,
    out: outside.filter((p) => p.cls === "out").map((p) => p.via),
    rest: outside.filter((p) => p.cls !== "out").map((p) => p.via),
    similar,
    keptOut: cands.filter((c) => c.src === "tree" && c.cls === "out").length,
  };
}

/**
 * 今の番の候補（純関数・本番と夜の数えの入口）: 木の頭（mapTreeRoutesAt の k＝上限−1・apply と then は false）・L1 の当てはめ（mapTreeRouteFitAt）・
 * 似た番の頭1（brainRouteSimilarHeadOf・今の駅と同じ駅・札は beforeMs より前に分かった物だけ）から brainRouteCandsOf
 */
export function brainRouteCandsAt(t: MapTreeRead, at: MapTreeWhere, similarRows: readonly BrainRouteSimilarRow[], beforeMs: number, o: { max?: number } = {}): BrainRouteCands | null {
  const max = maxOf(o.max);
  const routes = mapTreeRoutesAt(t, at, { k: brainRouteFitTreeKOf(max), apply: false, then: false });
  if (!routes) return null;
  return brainRouteCandsOf(routes, mapTreeRouteFitAt(t, at, { then: false }), brainRouteSimilarHeadOf(similarRows, at.station, beforeMs), { max });
}
