// scripts/lib/map-tree-routes-cover.ts — 逆算の道（#2003）の物差し（純関数・LLM 0・DB 0）
// 2026-12-28 作業員W1（台帳 #2003・統括役 12/28 13時台の決め①: k は 3 で始め、k=5 の入る割合も同じ記録に並べる・KB b4b99aa9 ⑤ の物差しの下ごしらえ・b7f033b5 素朴な基準と並べる）:
//   会話を1つずつ外して木を作り直し（その会話の番が木にも網にも入らない＝自分の答えを見ない）、外した会話の竹内さん本人の番ごとに道を k 通り出して数える。
//   1手先＝実際に変わった次の駅（表の direction_detail.later[0]・木の枝と同じ向き）が道の1手先に入るか。
//   2手先（道のまま）＝1手先が当たった道の網の2手目が later[1] か。2手先（駅）＝k 本の道の2手目のどれかが later[1] か（map-check の next2 と同じ向き・1手先は問わない）。
//   素朴な基準＝駅の段だけの道（木の1つ目なし・同じ網）。数えるのは道が作れた番（道が作れない番＝その駅の厚い節が他の会話に無い等は別に数える）。
//   ここで数えるのは「候補に入るか」まで（選ぶのはブレイン＝選んだ道の当たりはスイッチの後の本番の影で数える）。数だけ（会話 id・本文・名前は出さない）
import { buildMapTree, mapTreeApplicable, mapTreeQualityRow, type MapTreeRow } from "./map-tree";
import { mapTreeOf } from "../../app/lib/map-tree-read";
import { MAP_TREE_ROUTES_K, MAP_TREE_ROUTES_K_MAX, mapTreeRoutesAt, mapTreeRoutesCoverOf, type MapTreeRoutes } from "../../app/lib/map-tree-routes";

/** quality_daily の1行の名（案・晩の鎖に入れるかは統括役が決める） */
export const MAP_TREE_ROUTES_METRIC = "route:map_tree_routes";
export const MAP_TREE_ROUTES_COVER_V = "map-tree-routes-cover@1";

export type CoverTally = { n: number; hit: number; pct: number | null };
export type MapTreeRoutesCoverK = {
  k: number;
  /** 道（木の1つ目＋駅の段） */
  hop1: CoverTally; hop2Path: CoverTally; hop2Any: CoverTally;
  /** 素朴な基準（駅の段だけ） */
  base1: CoverTally; base2Path: CoverTally; base2Any: CoverTally;
  /** 番あたりの道の数・そのうち申込まで道がある数（道のある番の平均） */
  routesAvg: number | null; toApplyAvg: number | null;
};
export type MapTreeRoutesCover = {
  v: string;
  /** 外して数えた会話・当てはまる番（駅と1手先が分かる・申込以降でない）・道が作れた番・作れない番・2手先の分かる番（道あり） */
  convs: number; samples: number; withRoutes: number; noRoutes: number; with2: number;
  /** 道の作れた番の読めた段（1 駅・2 駅:場面・3 お客様の通）と上の段へ戻した番・木の1つ目がある番 */
  depth: Record<"1" | "2" | "3", number>; backoff: number; tree1: number;
  byK: MapTreeRoutesCoverK[];
};

const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const avg = (a: number, b: number): number | null => (b ? Math.round((a / b) * 100) / 100 : null);
const cut = (r: MapTreeRoutes | null, k: number): MapTreeRoutes | null => (r ? { ...r, routes: r.routes.slice(0, k) } : null);

/**
 * 物差し（純関数）。rows は木の行（scripts/map-tree-build の mapTreeRowsOf の形・竹内さん本人の番）。
 * k の短い道は長い道の頭と同じ（mapTreeRoutesAt は同じ順で k 本で止める）＝k の上限で1回だけ作って頭を切る
 */
export function mapTreeRoutesCoverOfRows(rows: readonly MapTreeRow[], o: { nowMs: number; thinN?: number; thinConvs?: number; mapFp?: string | null; kMax?: number }): MapTreeRoutesCover {
  const kMax = Math.min(MAP_TREE_ROUTES_K_MAX, Math.max(1, Math.floor(Number.isFinite(o.kMax) ? (o.kMax as number) : MAP_TREE_ROUTES_K_MAX)));
  const builtAt = new Date(o.nowMs).toISOString();
  const day = new Date(o.nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const byConv = new Map<string, MapTreeRow[]>();
  for (const r of rows) { const a = byConv.get(r.conv); if (a) a.push(r); else byConv.set(r.conv, [r]); }
  type Acc = { n: number; hit: number };
  const z = (): Acc => ({ n: 0, hit: 0 });
  const acc = Array.from({ length: kMax }, (_, i) => ({ k: i + 1, hop1: z(), hop2Path: z(), hop2Any: z(), base1: z(), base2Path: z(), base2Any: z(), routes: 0, toApply: 0 }));
  const depth: Record<"1" | "2" | "3", number> = { 1: 0, 2: 0, 3: 0 };
  let convs = 0, samples = 0, withRoutes = 0, noRoutes = 0, with2 = 0, backoff = 0, tree1 = 0;
  const score = (a: Acc, hit: boolean) => { a.n++; if (hit) a.hit++; };
  for (const cv of [...byConv.keys()].sort()) {
    const mine = byConv.get(cv)!.filter((r) => mapTreeApplicable(r) && !!r.station && !!r.later[0]);
    if (!mine.length) continue;
    convs++;
    const rest = rows.filter((r) => r.conv !== cv);
    const b = buildMapTree(rest, { thinN: o.thinN, thinConvs: o.thinConvs, mapFp: o.mapFp ?? null });
    const t = mapTreeOf(mapTreeQualityRow(b, day, builtAt).detail, { nowMs: o.nowMs, maxAgeHours: null });
    for (const r of mine) {
      samples++;
      const y1 = r.later[0], y2 = r.later[1] ?? null;
      const top = t ? mapTreeRoutesAt(t, { station: r.station, scene: r.scene, ck: r.ck }, { k: kMax }) : null;
      if (!top) { noRoutes++; continue; }
      withRoutes++;
      depth[String(top.at.node.depth) as "1" | "2" | "3"]++;
      if (top.at.backoff) backoff++;
      if (top.routes[0]?.src === "tree") tree1++;
      if (y2) with2++;
      const base = t ? mapTreeRoutesAt(t, { station: r.station }, { k: kMax }) : null;
      for (const a of acc) {
        const rk = cut(top, a.k), bk = cut(base, a.k);
        const c = mapTreeRoutesCoverOf(rk, y1, y2), cb = mapTreeRoutesCoverOf(bk, y1, y2);
        score(a.hop1, c.hop1 === true);
        score(a.base1, cb.hop1 === true);
        if (y2) {
          score(a.hop2Path, c.hop2 === true);
          score(a.hop2Any, !!rk && rk.routes.some((x) => x.path[2] === y2));
          score(a.base2Path, cb.hop2 === true);
          score(a.base2Any, !!bk && bk.routes.some((x) => x.path[2] === y2));
        }
        a.routes += rk!.routes.length;
        a.toApply += rk!.routes.filter((x) => x.steps !== null).length;
      }
    }
  }
  const done = (a: Acc): CoverTally => ({ n: a.n, hit: a.hit, pct: pct(a.hit, a.n) });
  return {
    v: MAP_TREE_ROUTES_COVER_V, convs, samples, withRoutes, noRoutes, with2, depth, backoff, tree1,
    byK: acc.map((a) => ({
      k: a.k, hop1: done(a.hop1), hop2Path: done(a.hop2Path), hop2Any: done(a.hop2Any), base1: done(a.base1), base2Path: done(a.base2Path), base2Any: done(a.base2Any),
      routesAvg: avg(a.routes, withRoutes), toApplyAvg: avg(a.toApply, withRoutes),
    })),
  };
}

/** 木の当てはまり（buildMapTree の fit.next2 の %・同じ行・その会話を除く）。並べるだけ */
export type MapTreeFit2Ref = { naive: number | null; treeDirect: number | null; treeChain: number | null; n: number };

/** 朝の数の行（数だけ・会話 id も本文も出さない） */
export function mapTreeRoutesCoverLinesOf(c: MapTreeRoutesCover, fit2: MapTreeFit2Ref | null = null): string[] {
  const p = (x: CoverTally) => (x.pct === null ? "—" : `${x.pct}%`);
  const out = [
    `逆算の道の物差し（#2003・竹内さん本人の番・会話を1つずつ外して木を作り直す・候補に入るか・数だけ）: 会話 ${c.convs}・番 ${c.samples}（道あり ${c.withRoutes}・道なし ${c.noRoutes}）・2手先の分かる番 ${c.with2}`
      + `・読めた段 駅 ${c.depth["1"]}／場面 ${c.depth["2"]}／通 ${c.depth["3"]}（上の段へ戻した ${c.backoff}・木の1つ目がある ${c.tree1}）`,
  ];
  for (const x of c.byK) {
    out.push(`- k=${x.k}${x.k === MAP_TREE_ROUTES_K ? "（今の既定）" : ""}: 1手先 ${p(x.hop1)}（駅の段だけ ${p(x.base1)}）・2手先 道のまま ${p(x.hop2Path)}（駅の段だけ ${p(x.base2Path)}）`
      + `・2手先の駅 ${p(x.hop2Any)}（駅の段だけ ${p(x.base2Any)}）・道の数 ${x.routesAvg ?? "—"}（申込まで道 ${x.toApplyAvg ?? "—"}）`);
  }
  if (fit2) out.push(`- 木の当てはまり（同じ行・1つだけ予想・その会話を除く）: 2手先 素朴 ${fit2.naive ?? "—"}%・木で直接 ${fit2.treeDirect ?? "—"}%・木で1手先から ${fit2.treeChain ?? "—"}%（${fit2.n}番）`);
  return out;
}

/** quality_daily の1日1行（value＝今の既定の k の1手先の入る割合・n＝道のある番） */
export function mapTreeRoutesCoverQualityRow(c: MapTreeRoutesCover, day: string, builtAt: string, extra: Record<string, unknown> = {}): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  const k3 = c.byK.find((x) => x.k === MAP_TREE_ROUTES_K) ?? null;
  return {
    day, metric: MAP_TREE_ROUTES_METRIC, scope: "all", value: k3?.hop1.pct ?? null, n: c.withRoutes, source: "map-tree-routes-cover",
    detail: { ...extra, built_at: builtAt, kDefault: MAP_TREE_ROUTES_K, ...c },
  };
}
