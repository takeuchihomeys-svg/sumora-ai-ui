// scripts/lib/map-tree-routes-cover.ts — 逆算の道（#2003）の物差し（純関数・LLM 0・DB 0）
// 2026-12-28 作業員W1（台帳 #2003・統括役 12/28 13時台の決め①: k は 3 で始め、k=5 の入る割合も同じ記録に並べる・KB b4b99aa9 ⑤ の物差しの下ごしらえ・b7f033b5 素朴な基準と並べる）:
//   会話を1つずつ外して木を作り直し（その会話の番が木にも網にも入らない＝自分の答えを見ない）、外した会話の竹内さん本人の番ごとに道を k 通り出して数える。
//   1手先＝実際に変わった次の駅（表の direction_detail.later[0]・木の枝と同じ向き）が道の1手先に入るか。
//   2手先（道のまま）＝1手先が当たった道の2手目（網の2手目か、1手先の駅の次に多い駅）が later[1] か。2手先（駅）＝道の2手目のどれかが later[1] か（map-check の next2 と同じ向き・1手先は問わない）。
//   素朴な基準＝駅の段だけの道（木の1つ目なし・同じ網）。数えるのは道が作れた番（道が作れない番＝その駅の厚い節が他の会話に無い等は別に数える）。
//   2026-12-28 17時台（統括役の決め・地図の案1・2 を採る）: 道は k の外の申込の1手（案1）と、1手先の駅の次に実際に一番多い駅（案2）を含めて数え、
//   案の前（9ef1c3ace の道＝k 本だけ・網の2手目だけ）も同じ記録に並べる（hop1K・hop2PathNet・hop2AnyNet）。k の外の申込の1手は k ごとに変わる＝k ごとに道を作る。
//   ここで数えるのは「候補に入るか」まで（選ぶのはブレイン＝選んだ道の当たりはスイッチの後の本番の影で数える）。数だけ（会話 id・本文・名前は出さない）
//   2026-12-29 作業員W1（#2003 手5「当てはめて判断」・統括役 12/29 19時台の OK「作る順は案のまま・(d) の夜の物差し」）: 道の当てはめ（app/lib/map-tree-route-fit.ts）も
//   同じ外し方で数える（fit）＝実際の次の駅が 当てはまりそう／少ない／数で外せる／駅の道に無い のどれに入ったか・詳しく書く道に入ったか・申込へ直に行った番・2手先・番あたりの道の数。
//   線の組（MAP_TREE_ROUTE_FIT_GRID＝割合の線 5%・10% × 外す番の線 10・20）を並べる（頭が今の既定）。台帳 #2003 の done_def ③ の「数で外した道に実際の次の駅が入る割合 2% 以下」は inOut で見る
//   2026-12-29 20時台（統括役「「申込へ直に外した 0.5%」を、(d) で別の数として毎晩出してください。L2 で、数だけで申込への道を「外せる」にしてよいかは、その数を見て決めます」）:
//   申込へ直に外した（applyOut＝実際に申込へ直に行った番のうち、申込への道を数で外せるにした番）を quality_daily の別の1行（MAP_TREE_ROUTES_APPLY_OUT_METRIC）と
//   別の1行の字にする。裏の向きの数（applyOutAt＝申込への道を数で外した番のうち、実際に申込へ直に行った番＝外し間違い）も同じ行に並べる
//   （申込へ直に行った番の 0.5% でも、外した番が少なければ外し間違いの割合は高い＝L2 の決めには両方が要る）
//   2026-12-29 20時台（統括役の決め「申込へ直に行く道は、数だけでは「外せる」にしないでください（「少ない」に留める）…夜の数はこのまま毎晩出して、0 が続くかを見ます」）:
//   L1 は申込への道を数で外さない（app/lib/map-tree-route-fit.ts の MAP_TREE_ROUTE_FIT_NEVER_OUT）＝この別の数は 0 が続くはずの見張り（0 でない晩は L1 の決まりが崩れた印）。
//   数え方そのものの試験は決めの前の形（fitNeverOut: []＝申込も数で外す）で回す（本番の夜は渡さない）
// 2026-12-31 作業員W1（台帳 #2098・KB b1092e9e・統括役 12/31 10:02「9か所のコードを新しい条件…にそろえる」）: 既定の数え方を時刻をそろえた形（cut "time"＝正）にした。
//   数える番ごとに、本番がその番の時に読めた表（切りの時刻 scripts/lib/map-time-cut.mapTimeCutOf＝番より前の一番新しい夜の作り直し JST 22:25 の日の 01:50）
//   より前に作られた行だけで、札もそこまでに分かった物だけ（mapTreeRowAtOf）で木を作る。同じ切りの番は同じ木で当てる（木を作る回＝晩の数）。
//   同じ会話の前の番も使う（本番の木にも入る）。会話を1つずつ外す古い数え（cut "loo"＝後の時刻の行も後から分かった札も入る＝甘い）は参考として
//   同じ1日1行の detail.loo に並べる（夜の台本が両方を数える）。版 @5
import { buildMapTree, mapTreeApplicable, mapTreeQualityRow, type MapTreeRow } from "./map-tree";
import { mapTreeOf, type MapTreeRead } from "../../app/lib/map-tree-read";
import { MAP_TIME_CUT_V, MAP_TIME_LAG, mapTimeGroupsOf, mapTimeLagLabelOf, mapTreeRowAtOf, type MapTimeLag } from "./map-time-cut";
import { MAP_TREE_ROUTES_K, MAP_TREE_ROUTES_K_MAX, mapTreeRouteSecondsOf, mapTreeRoutesAt, mapTreeRoutesCoverOf } from "../../app/lib/map-tree-routes";
import { MAP_TREE_APPLY } from "../../app/lib/map-tree-key";
import { MAP_TREE_ROUTE_FIT_OUT_MIN_N, MAP_TREE_ROUTE_FIT_SHARE, mapTreeRouteFitAt, mapTreeRouteFitDetailOf, mapTreeRouteFitWhereOf } from "../../app/lib/map-tree-route-fit";

/** quality_daily の1行の名（案・晩の鎖に入れるかは統括役が決める） */
export const MAP_TREE_ROUTES_METRIC = "route:map_tree_routes";
/** 申込へ直に外した（#2003・同じ台本が同じ晩に書く2本目の行・統括役 12/29 の決めの後は 0 が続くかの見張り） */
export const MAP_TREE_ROUTES_APPLY_OUT_METRIC = "route:map_tree_routes_apply_out";
/**
 * @3＝道の当てはめ（fit）を足した形・@4＝fit に applyOutAt（申込への道を数で外した番）を足し、L1 の決め（申込への道は数で外さない）の後で数える形（@3・@4 とも main に入る前）・
 * @5＝2026-12-31 #2098 既定の数え方を時刻をそろえた形に（1つ抜きは参考＝detail.loo）
 */
export const MAP_TREE_ROUTES_COVER_V = "map-tree-routes-cover@5";
/** 道の当てはめの線の組（#2003 手5・頭＝今の既定・下見の 944番で比べた組と同じ） */
export const MAP_TREE_ROUTE_FIT_GRID: ReadonlyArray<{ share: number; outMinN: number }> = [
  { share: MAP_TREE_ROUTE_FIT_SHARE, outMinN: MAP_TREE_ROUTE_FIT_OUT_MIN_N },
  { share: MAP_TREE_ROUTE_FIT_SHARE, outMinN: 20 },
  { share: 0.1, outMinN: MAP_TREE_ROUTE_FIT_OUT_MIN_N },
  { share: 0.1, outMinN: 20 },
];

export type CoverTally = { n: number; hit: number; pct: number | null };
export type MapTreeRoutesCoverK = {
  k: number;
  /** 道（木の1つ目＋駅の段・k の外の申込の1手＝案1・1手先の駅の次に多い駅＝案2 を含む） */
  hop1: CoverTally; hop2Path: CoverTally; hop2Any: CoverTally;
  /** 案の前（9ef1c3ace の道: k 本だけ・2手目は網の一番太い道だけ） */
  hop1K: CoverTally; hop2PathNet: CoverTally; hop2AnyNet: CoverTally;
  /** 素朴な基準（駅の段だけ・案1・案2 は入れる） */
  base1: CoverTally; base2Path: CoverTally; base2Any: CoverTally;
  /** 番あたりの道の数（k の外の申込の1手も入る）・そのうち申込まで道がある数・k の外の申込の1手を足した番の割合・1手先の駅の次に多い駅のある道の数（道のある番の平均） */
  routesAvg: number | null; toApplyAvg: number | null; applyAvg: number | null; thenAvg: number | null;
};
/** 道の当てはめの物差し（線の組1つ）。tally の n＝道の当てはめが作れた番（applyFit・applyOut は申込へ直に行った番・hop2 は2手先の分かる番） */
export type MapTreeRouteFitCoverCell = {
  share: number; outMinN: number;
  /** 道の当てはめが作れた番・作れない番（入口は逆算の道と同じ＝駅の厚い節と次の駅がある番） */
  n: number; noFit: number;
  /** 実際の次の駅（later[0]）が 当てはまりそう／少ない／数で外せる／今の駅の道に無い に入った番・詳しく書く道（頭3本＋申込への1手）に入った番 */
  inFit: CoverTally; inFew: CoverTally; inOut: CoverTally; none: CoverTally; inDetail: CoverTally;
  /** 実際に申込へ直に行った番（later[0]＝申込）のうち 当てはまりそう・数で外せる に入った番 */
  applyFit: CoverTally; applyOut: CoverTally;
  /** 裏の向き: 申込への道を数で外せるにした番（n）のうち、実際に申込へ直に行った番（hit＝外し間違い・applyOut の hit と同じ数） */
  applyOutAt: CoverTally;
  /** 2手先: 実際の次の駅の道が当てはまりそうでその次が later[1]・当てはまりそうの道のどれかのその次が later[1] */
  hop2Path: CoverTally; hop2Any: CoverTally;
  /** 番あたりの道の数（当てはまりそう・少ない・数で外せる・詳しく書く道） */
  fitAvg: number | null; fewAvg: number | null; outAvg: number | null; detailAvg: number | null;
};
export type MapTreeRoutesCover = {
  v: string;
  /** 2026-12-31 #2098: 数え方（time＝時刻をそろえた＝正・loo＝会話を1つずつ外す＝参考）・time の版と遅れの読み・木を作った回（time＝切りの数・loo＝会話の数） */
  cut?: "time" | "loo"; cutV?: string | null; lag?: string | null; trees?: number;
  /** 外して数えた会話・当てはまる番（駅と1手先が分かる・申込以降でない）・道が作れた番・作れない番・2手先の分かる番（道あり） */
  convs: number; samples: number; withRoutes: number; noRoutes: number; with2: number;
  /** 道の作れた番の読めた段（1 駅・2 駅:場面・3 お客様の通）と上の段へ戻した番・木の1つ目がある番 */
  depth: Record<"1" | "2" | "3", number>; backoff: number; tree1: number;
  byK: MapTreeRoutesCoverK[];
  /** 2026-12-29 #2003 手5: 道の当てはめ（線の組ごと・頭＝今の既定） */
  fit: MapTreeRouteFitCoverCell[];
};

const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 1000) / 10 : null);
const avg = (a: number, b: number): number | null => (b ? Math.round((a / b) * 100) / 100 : null);

/**
 * 物差し（純関数）。rows は木の行（scripts/map-tree-build の mapTreeRowsOf の形・竹内さん本人の番）。
 * k ごとに道を作る（k の外の申込の1手は k 本に申込があるかで変わる）。案の前の道は mapTreeRoutesAt の apply・then を false にした物
 */
export function mapTreeRoutesCoverOfRows(rows: readonly MapTreeRow[], o: { nowMs: number; thinN?: number; thinConvs?: number; mapFp?: string | null; kMax?: number; fitNeverOut?: readonly string[]; cut?: "time" | "loo"; lag?: MapTimeLag }): MapTreeRoutesCover {
  const mode = o.cut ?? "time";
  const lag = o.lag === undefined ? MAP_TIME_LAG : o.lag;
  const kMax = Math.min(MAP_TREE_ROUTES_K_MAX, Math.max(1, Math.floor(Number.isFinite(o.kMax) ? (o.kMax as number) : MAP_TREE_ROUTES_K_MAX)));
  const builtAt = new Date(o.nowMs).toISOString();
  const day = new Date(o.nowMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const byConv = new Map<string, MapTreeRow[]>();
  for (const r of rows) { const a = byConv.get(r.conv); if (a) a.push(r); else byConv.set(r.conv, [r]); }
  type Acc = { n: number; hit: number };
  const z = (): Acc => ({ n: 0, hit: 0 });
  const acc = Array.from({ length: kMax }, (_, i) => ({ k: i + 1, hop1: z(), hop2Path: z(), hop2Any: z(), hop1K: z(), hop2PathNet: z(), hop2AnyNet: z(), base1: z(), base2Path: z(), base2Any: z(), routes: 0, toApply: 0, apply: 0, then: 0 }));
  const fitAcc = MAP_TREE_ROUTE_FIT_GRID.map((g) => ({
    ...g, n: 0, noFit: 0, fit: 0, few: 0, out: 0, none: 0, detail: 0, applyN: 0, applyFit: 0, applyOut: 0, applyOutAt: 0, n2: 0, hop2Path: 0, hop2Any: 0, fitSum: 0, fewSum: 0, outSum: 0, detSum: 0,
  }));
  const depth: Record<"1" | "2" | "3", number> = { 1: 0, 2: 0, 3: 0 };
  let convs = 0, samples = 0, withRoutes = 0, noRoutes = 0, with2 = 0, backoff = 0, tree1 = 0, trees = 0;
  const score = (a: Acc, hit: boolean) => { a.n++; if (hit) a.hit++; };
  /** 木を作って読む（行が無い＝最初の晩は木なし） */
  const treeOf = (xs: readonly MapTreeRow[]): MapTreeRead | null => {
    trees++;
    if (!xs.length) return null;
    const b = buildMapTree(xs, { thinN: o.thinN, thinConvs: o.thinConvs, mapFp: o.mapFp ?? null });
    return mapTreeOf(mapTreeQualityRow(b, day, builtAt).detail, { nowMs: o.nowMs, maxAgeHours: null });
  };
  const isSample = (r: MapTreeRow) => mapTreeApplicable(r) && !!r.station && !!r.later[0];
  /** 外した木（loo）か切りの時刻の木（time）の並び: 木と、その木で当てる番 */
  const jobs: Array<{ t: () => MapTreeRead | null; mine: MapTreeRow[] }> = [];
  if (mode === "loo") {
    for (const cv of [...byConv.keys()].sort()) {
      const mine = byConv.get(cv)!.filter(isSample);
      if (!mine.length) continue;
      convs++;
      jobs.push({ t: () => treeOf(rows.filter((r) => r.conv !== cv)), mine });
    }
  } else {
    // 時刻をそろえた（正）: 会話の順・会話の中は時刻の順に並べてから切りの時刻で束ねる（同じ切りの番は同じ木）
    const all = [...byConv.keys()].sort().flatMap((cv) => byConv.get(cv)!.filter(isSample).sort((a, b) => a.atMs - b.atMs));
    convs = new Set(all.map((r) => r.conv)).size;
    for (const g of mapTimeGroupsOf(all, (r) => r.atMs, lag)) {
      jobs.push({ t: () => treeOf(rows.map((r) => mapTreeRowAtOf(r, g.cut)).filter((r): r is MapTreeRow => r !== null)), mine: g.items });
    }
  }
  for (const job of jobs) {
    const t = job.t();
    for (const r of job.mine) {
      samples++;
      const y1 = r.later[0], y2 = r.later[1] ?? null;
      const where = { station: r.station, scene: r.scene, ck: r.ck };
      // #2003 手5: 道の当てはめ（線の組ごと・道の無い番も数える＝逆算の道の continue の前）
      for (const g of fitAcc) {
        const f = t ? mapTreeRouteFitAt(t, where, { share: g.share, outMinN: g.outMinN, neverOut: o.fitNeverOut }) : null;
        const w = mapTreeRouteFitWhereOf(f, y1);
        if (!f || !w) { g.noFit++; continue; }
        g.n++;
        g[w.cls]++;
        if (w.detail) g.detail++;
        if (y1 === MAP_TREE_APPLY) { g.applyN++; if (w.cls === "fit") g.applyFit++; if (w.cls === "out") g.applyOut++; }
        if (f.paths.some((x) => x.via === MAP_TREE_APPLY && x.cls === "out")) g.applyOutAt++;
        if (y2) {
          g.n2++;
          if (f.paths.some((x) => x.via === y1 && x.cls === "fit" && x.then?.station === y2)) g.hop2Path++;
          if (f.paths.some((x) => x.cls === "fit" && x.then?.station === y2)) g.hop2Any++;
        }
        for (const x of f.paths) { if (x.cls === "fit") g.fitSum++; else if (x.cls === "few") g.fewSum++; else g.outSum++; }
        g.detSum += mapTreeRouteFitDetailOf(f).length;
      }
      const top = t ? mapTreeRoutesAt(t, where, { k: kMax }) : null;
      if (!top) { noRoutes++; continue; }
      withRoutes++;
      depth[String(top.at.node.depth) as "1" | "2" | "3"]++;
      if (top.at.backoff) backoff++;
      if (top.routes[0]?.src === "tree") tree1++;
      if (y2) with2++;
      for (const a of acc) {
        const rk = mapTreeRoutesAt(t!, where, { k: a.k }), r0 = mapTreeRoutesAt(t!, where, { k: a.k, apply: false, then: false }), bk = mapTreeRoutesAt(t!, { station: r.station }, { k: a.k });
        const c = mapTreeRoutesCoverOf(rk, y1, y2), c0 = mapTreeRoutesCoverOf(r0, y1, y2), cb = mapTreeRoutesCoverOf(bk, y1, y2);
        score(a.hop1, c.hop1 === true);
        score(a.hop1K, c0.hop1 === true);
        score(a.base1, cb.hop1 === true);
        if (y2) {
          score(a.hop2Path, c.hop2 === true);
          score(a.hop2Any, !!rk && rk.routes.some((x) => mapTreeRouteSecondsOf(x).includes(y2)));
          score(a.hop2PathNet, c0.hop2 === true);
          score(a.hop2AnyNet, !!r0 && r0.routes.some((x) => x.path[2] === y2));
          score(a.base2Path, cb.hop2 === true);
          score(a.base2Any, !!bk && bk.routes.some((x) => mapTreeRouteSecondsOf(x).includes(y2)));
        }
        a.routes += rk!.routes.length;
        a.toApply += rk!.routes.filter((x) => x.steps !== null).length;
        if (rk!.routes.some((x) => x.src === "apply")) a.apply++;
        a.then += rk!.routes.filter((x) => !!x.then).length;
      }
    }
  }
  const done = (a: Acc): CoverTally => ({ n: a.n, hit: a.hit, pct: pct(a.hit, a.n) });
  return {
    v: MAP_TREE_ROUTES_COVER_V, cut: mode, cutV: mode === "time" ? MAP_TIME_CUT_V : null, lag: mode === "time" ? mapTimeLagLabelOf(lag) : null, trees,
    convs, samples, withRoutes, noRoutes, with2, depth, backoff, tree1,
    byK: acc.map((a) => ({
      k: a.k, hop1: done(a.hop1), hop2Path: done(a.hop2Path), hop2Any: done(a.hop2Any), hop1K: done(a.hop1K), hop2PathNet: done(a.hop2PathNet), hop2AnyNet: done(a.hop2AnyNet),
      base1: done(a.base1), base2Path: done(a.base2Path), base2Any: done(a.base2Any),
      routesAvg: avg(a.routes, withRoutes), toApplyAvg: avg(a.toApply, withRoutes), applyAvg: avg(a.apply, withRoutes), thenAvg: avg(a.then, withRoutes),
    })),
    fit: fitAcc.map((g) => {
      const tl = (hit: number, n: number): CoverTally => ({ n, hit, pct: pct(hit, n) });
      return {
        share: g.share, outMinN: g.outMinN, n: g.n, noFit: g.noFit,
        inFit: tl(g.fit, g.n), inFew: tl(g.few, g.n), inOut: tl(g.out, g.n), none: tl(g.none, g.n), inDetail: tl(g.detail, g.n),
        applyFit: tl(g.applyFit, g.applyN), applyOut: tl(g.applyOut, g.applyN), applyOutAt: tl(g.applyOut, g.applyOutAt), hop2Path: tl(g.hop2Path, g.n2), hop2Any: tl(g.hop2Any, g.n2),
        fitAvg: avg(g.fitSum, g.n), fewAvg: avg(g.fewSum, g.n), outAvg: avg(g.outSum, g.n), detailAvg: avg(g.detSum, g.n),
      };
    }),
  };
}

/** 木の当てはまり（buildMapTree の fit.next2 の %・同じ行）。並べるだけ。cut＝数え方（2026-12-31 #2098 から time-cut＝時刻をそろえた・loo＝その会話を除く） */
export type MapTreeFit2Ref = { naive: number | null; treeDirect: number | null; treeChain: number | null; n: number; cut?: string };

/** 朝の数の行（数だけ・会話 id も本文も出さない） */
export function mapTreeRoutesCoverLinesOf(c: MapTreeRoutesCover, fit2: MapTreeFit2Ref | null = null, loo: MapTreeRoutesCover | null = null): string[] {
  const p = (x: CoverTally) => (x.pct === null ? "—" : `${x.pct}%`);
  const how = c.cut === "loo" ? "会話を1つずつ外して木を作り直す（参考の古い数え）"
    : `時刻をそろえた（その番の時に本番が読めた表だけ・${c.lag ?? ""}・木 ${c.trees ?? "—"}回・#2098）`;
  const out = [
    `逆算の道の物差し（#2003・竹内さん本人の番・${how}・候補に入るか・数だけ）: 会話 ${c.convs}・番 ${c.samples}（道あり ${c.withRoutes}・道なし ${c.noRoutes}）・2手先の分かる番 ${c.with2}`
      + `・読めた段 駅 ${c.depth["1"]}／場面 ${c.depth["2"]}／通 ${c.depth["3"]}（上の段へ戻した ${c.backoff}・木の1つ目がある ${c.tree1}）`,
  ];
  for (const x of c.byK) {
    out.push(`- k=${x.k}${x.k === MAP_TREE_ROUTES_K ? "（今の既定）" : ""}: 1手先 ${p(x.hop1)}（案1 の前 ${p(x.hop1K)}・駅の段だけ ${p(x.base1)}）・2手先 道のまま ${p(x.hop2Path)}（案2 の前 ${p(x.hop2PathNet)}・駅の段だけ ${p(x.base2Path)}）`
      + `・2手先の駅 ${p(x.hop2Any)}（案2 の前 ${p(x.hop2AnyNet)}・駅の段だけ ${p(x.base2Any)}）・道の数 ${x.routesAvg ?? "—"}（申込まで道 ${x.toApplyAvg ?? "—"}・k の外の申込 ${x.applyAvg ?? "—"}・次は ${x.thenAvg ?? "—"}）`);
  }
  if (fit2) out.push(`- 木の当てはまり（同じ行・1つだけ予想・${fit2.cut === undefined || fit2.cut === "loo" ? "その会話を除く" : "時刻をそろえた"}）: 2手先 素朴 ${fit2.naive ?? "—"}%・木で直接 ${fit2.treeDirect ?? "—"}%・木で1手先から ${fit2.treeChain ?? "—"}%（${fit2.n}番）`);
  // 2026-12-29 #2003 手5: 道の当てはめ（線の組ごと・頭が今の既定）
  for (const [i, f] of (c.fit ?? []).entries()) {
    out.push(`- 道の当てはめ（#2003 手5・数だけ）線 ${Math.round(f.share * 100)}%・外す ${f.outMinN}番以上${i === 0 ? "（今の既定）" : ""}: 番 ${f.n}（作れない ${f.noFit}）・実際の次の駅が `
      + `当てはまりそう ${p(f.inFit)}（${f.fitAvg ?? "—"}本）・少ない ${p(f.inFew)}（${f.fewAvg ?? "—"}本）・数で外せる ${p(f.inOut)}（${f.outAvg ?? "—"}本・線は 2% 以下）・駅の道に無い ${p(f.none)}`
      + `・詳しく書く道 ${p(f.inDetail)}（${f.detailAvg ?? "—"}本）・申込へ直に ${f.applyFit.n}番のうち当てはまりそう ${p(f.applyFit)}・外した ${p(f.applyOut)}・2手先 道のまま ${p(f.hop2Path)}・どれかのその次 ${p(f.hop2Any)}`);
  }
  // 2026-12-29 20時台（統括役）: 申込へ直に外した＝別の数（quality_daily MAP_TREE_ROUTES_APPLY_OUT_METRIC と同じ数）。決めの後は申込への道を数で外さない＝0 が続くかの見張り
  const [d, ...others] = c.fit ?? [];
  if (d) {
    out.push(`- 申込へ直に外した（#2003 の見張り・申込への道は数だけでは外さない＝0 が続くはず・今の既定 線 ${Math.round(d.share * 100)}%・外す ${d.outMinN}番以上）: 申込へ直に ${d.applyOut.n}番のうち 数で外した ${d.applyOut.hit}番（${p(d.applyOut)}）`
      + `・申込への道を数で外した ${d.applyOutAt.n}番のうち 実際に申込へ直に ${d.applyOutAt.hit}番（${p(d.applyOutAt)}）`
      + (others.length ? `｜ほかの線 ${others.map((x) => `${Math.round(x.share * 100)}%・${x.outMinN}番 ${p(x.applyOut)}（外した ${x.applyOutAt.n}番のうち ${x.applyOutAt.hit}番）`).join("／")}` : ""));
  }
  // 2026-12-31 #2098: 参考＝会話を1つずつ外す古い数え（後の時刻の行と後から分かった札も入る＝甘い）。正（時刻をそろえた）との差を同じ行に並べる
  if (loo) {
    const k3 = c.byK.find((x) => x.k === MAP_TREE_ROUTES_K) ?? null, l3 = loo.byK.find((x) => x.k === MAP_TREE_ROUTES_K) ?? null;
    const f0 = (c.fit ?? [])[0] ?? null, l0 = (loo.fit ?? [])[0] ?? null;
    const diff = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? "—" : `${Math.round((a - b) * 10) / 10 > 0 ? "+" : ""}${Math.round((a - b) * 10) / 10}点`);
    out.push(`- 参考 1つ抜き（旧・会話を1つずつ外す・後から分かった札も入る）: 番 ${loo.samples}（道あり ${loo.withRoutes}）・k=${MAP_TREE_ROUTES_K} の1手先 ${l3 ? p(l3.hop1) : "—"}（正 ${k3 ? p(k3.hop1) : "—"}・正−旧 ${diff(k3?.hop1.pct, l3?.hop1.pct)}）`
      + `・2手先 道のまま ${l3 ? p(l3.hop2Path) : "—"}（正 ${k3 ? p(k3.hop2Path) : "—"}）・当てはまりそう ${l0 ? p(l0.inFit) : "—"}（正 ${f0 ? p(f0.inFit) : "—"}・正−旧 ${diff(f0?.inFit.pct, l0?.inFit.pct)}）`
      + `・数で外せる ${l0 ? p(l0.inOut) : "—"}（正 ${f0 ? p(f0.inOut) : "—"}）`);
  }
  return out;
}

/** 参考の古い数え（1つ抜き）を1日1行の detail に入れる形（k ごとの1手先・2手先と道の当てはめの頭の線・数だけ） */
export function mapTreeRoutesCoverLooRefOf(loo: MapTreeRoutesCover): Record<string, unknown> {
  return {
    cut: loo.cut ?? "loo", v: loo.v, convs: loo.convs, samples: loo.samples, withRoutes: loo.withRoutes, noRoutes: loo.noRoutes, with2: loo.with2,
    byK: loo.byK.map((x) => ({ k: x.k, hop1: x.hop1, hop2Path: x.hop2Path, hop2Any: x.hop2Any, base1: x.base1 })),
    fit: (loo.fit ?? []).map((f) => ({ share: f.share, outMinN: f.outMinN, n: f.n, noFit: f.noFit, inFit: f.inFit, inFew: f.inFew, inOut: f.inOut, none: f.none, applyOut: f.applyOut, applyOutAt: f.applyOutAt })),
  };
}

/** quality_daily の1日1行（value＝今の既定の k の1手先の入る割合・n＝道のある番） */
export function mapTreeRoutesCoverQualityRow(c: MapTreeRoutesCover, day: string, builtAt: string, extra: Record<string, unknown> = {}): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  const k3 = c.byK.find((x) => x.k === MAP_TREE_ROUTES_K) ?? null;
  return {
    day, metric: MAP_TREE_ROUTES_METRIC, scope: "all", value: k3?.hop1.pct ?? null, n: c.withRoutes, source: "map-tree-routes-cover",
    detail: { ...extra, built_at: builtAt, kDefault: MAP_TREE_ROUTES_K, ...c },
  };
}

/**
 * 申込へ直に外した（#2003 L2 の決め用の別の数）の quality_daily の1日1行。同じ台本が同じ晩に MAP_TREE_ROUTES_METRIC の行と並べて書く。
 * value＝今の既定の線（線の組の頭）で、実際に申込へ直に行った番のうち申込への道を数で外せるにした割合・n＝申込へ直に行った番（道の当てはめが作れた番だけ）。
 * detail の cells は線の組ごと（頭＝今の既定）に 申込へ直に外した（applyOut）・当てはまりそう（applyFit）・裏の向き（applyOutAt＝数で外した番のうち実際に申込）。数だけ（会話 id も本文も入らない）
 */
export function mapTreeRoutesApplyOutQualityRow(c: MapTreeRoutesCover, day: string, builtAt: string, extra: Record<string, unknown> = {}): { day: string; metric: string; scope: string; value: number | null; n: number; source: string; detail: Record<string, unknown> } {
  const d = (c.fit ?? [])[0] ?? null;
  return {
    day, metric: MAP_TREE_ROUTES_APPLY_OUT_METRIC, scope: "all", value: d?.applyOut.pct ?? null, n: d?.applyOut.n ?? 0, source: "map-tree-routes-cover",
    detail: {
      ...extra, built_at: builtAt, v: c.v, samples: c.samples, fitDefault: { share: MAP_TREE_ROUTE_FIT_SHARE, outMinN: MAP_TREE_ROUTE_FIT_OUT_MIN_N },
      cells: (c.fit ?? []).map((f) => ({ share: f.share, outMinN: f.outMinN, n: f.n, applyOut: f.applyOut, applyFit: f.applyFit, applyOutAt: f.applyOutAt })),
    },
  };
}
