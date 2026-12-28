// npx tsx app/lib/__tests__/map-tree-routes.test.ts
// 2026-12-28 作業員W1（台帳 #2003）: 逆算の道を k 通り並べる純関数（app/lib/map-tree-routes.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 並べ方＝木の1つ目（今の節が駅より細かい時だけ）＋駅の段の次の駅で埋める・同じ駅は1つ・番の多い順／
//   終わり（失注・止まり・まだ）は道にしない・申込は1手の道／どの道も 今の駅 → 1手先 → … → 申込 か、1手先で止まる（網に太い道が無い）／
//   k は 0〜5 に丸める／申込から先・駅の節が無い・道が1つも無い時は出さない／
//   1行は数だけ・勧めない・長すぎる時は後ろの道から網の道を外す→後ろの道を落とす／根拠の印は数えられる／会話 id は出ない／
//   物差し（1手先・2手先が候補に入るか）は候補の無い番を数えない
//   2026-12-28 17時台（統括役の決め・地図の案1・2）: 案1＝駅に申込の枝があり k 本に申込が無い時だけ、申込への1手を k の外の最後に1つ（1行を縮める時も最後まで残す）／
//   案2＝道ごとに1手先の駅の次に一番多い駅（then・終わりは除く・申込の道と節の無い駅は無し）・網の道の2手目と同じ駅なら1行に書かない・縮める時は一番先に外す／
//   apply・then を false にすると 9ef1c3ace の道と同じ
import assert from "node:assert/strict";
import { buildMapTree, mapTreeNodeRecordsOf, mapTreeQualityRow, type MapTreeRow } from "../../../scripts/lib/map-tree";
import { MAP_TREE_APPLY, MAP_TREE_BY_CONV_IN_TABLE } from "../map-tree-key";
import { mapTreeOf, mapTreeWithByConvRows, type MapTreeNames, type MapTreeRead } from "../map-tree-read";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MAP_TREE_ROUTES_EVIDENCE, MAP_TREE_ROUTES_K, MAP_TREE_ROUTES_K_MAX, MAP_TREE_ROUTES_LINE_MAX, MAP_TREE_ROUTES_MARK,
  mapTreeRouteSecondsOf, mapTreeRoutesAt, mapTreeRoutesCountOf, mapTreeRoutesCoverOf, mapTreeRoutesEvidenceOf, mapTreeRoutesLineOf, mapTreeRoutesLineOn, type MapTreeRoutes,
} from "../map-tree-routes";
import { stationExpectMapFpOf } from "../station-expect";
import { MAIN_ROUTE, ROUTE_NODES } from "../apply-route-map";

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const rep = (n: number, f: (i: number) => MapTreeRow): MapTreeRow[] => Array.from({ length: n }, (_, i) => f(i));
// 作り物の木（会話 id は「cv-」で始める＝木にも道にも1行にも入らない事を確かめる）
const rows: MapTreeRow[] = [
  // pickup:cost > question（6番・5会話）: 見積へ4番・3会話（うち申込まで 2番＝同じ1会話の2番）・提案へ2
  ...rep(6, (i) => R({ conv: i < 2 ? "cv-a0" : `cv-a${i}`, later: i < 4 ? ["estimate"] : ["proposing"], stage: i < 2 ? "applied" : "open" })),
  // pickup:cost > thanks（3番＝薄い・場面へ戻す）: 提案へ3
  ...rep(3, (i) => R({ conv: `cv-t${i}`, ck: "thanks", later: ["proposing"] })),
  // pickup:（場面なし）> question（8番）: 提案へ6（うち1番は申込まで）・内覧調整へ2
  ...rep(8, (i) => R({ conv: `cv-o${i}`, scene: "other", later: i < 6 ? ["proposing"] : ["viewing_arrange"], stage: i === 0 ? "applied" : "open" })),
  // 同じ節の 2番は失注（終わり＝道にしない）・1番は次の駅なしで申込（申込は1手の道）
  ...rep(2, (i) => R({ conv: `cv-l${i}`, scene: "other", stage: "lost" })),
  R({ conv: "cv-x0", scene: "other", stage: "applied" }),
  // proposing（6番）: 5番が申込へ・1番は失注
  ...rep(6, (i) => R({ conv: `cv-p${i}`, station: "proposing", later: i < 5 ? ["applying"] : [], stage: i < 5 ? "applied" : "lost" })),
  // estimate（7番）: 提案へ5（太い）・申込へ2（薄い枝＝網の道にならない）
  ...rep(7, (i) => R({ conv: `cv-e${i}`, station: "estimate", later: i < 5 ? ["proposing"] : ["applying"], stage: i < 5 ? "open" : "applied" })),
  // hearing（5番）: 全部失注＝次の駅が無い（道が1つも無い）
  ...rep(5, (i) => R({ conv: `cv-h${i}`, station: "hearing", stage: "lost" })),
];
const FP = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
const BUILT = "2026-12-28T13:00:00.000Z";
const NOW = Date.parse(BUILT) + 3_600_000;
const b = buildMapTree(rows, { mapFp: FP });
const t: MapTreeRead = mapTreeOf(mapTreeQualityRow(b, "2026-12-28", BUILT).detail, { nowMs: NOW, mapFp: FP })!;
assert.ok(t, "作り物の木が読める");
const NAMES: MapTreeNames = {
  station: (id) => ({ pickup: "ピックアップ", proposing: "提案", estimate: "見積", viewing_arrange: "内覧調整", hearing: "ヒアリング" } as Record<string, string>)[id] ?? id,
};
const brief = (r: MapTreeRoutes | null) => r && r.routes.map((x) => [x.via, x.src, x.n, x.of, x.convs, x.reached, x.path.join(">"), x.steps, x.pPath, x.reachedConvs]);

// 前提の数（木の網そのまま・この試験の数の出どころ）
{
  assert.deepEqual(t.best.find((x) => x.from === "proposing"), { from: "proposing", path: ["proposing", "applying"], steps: 1, p: 0.833 });
  assert.deepEqual(t.best.find((x) => x.from === "estimate"), { from: "estimate", path: ["estimate", "proposing", "applying"], steps: 2, p: 0.595 }, "薄い 見積→申込 は網の道にならない");
  assert.equal(t.best.some((x) => x.from === "viewing_arrange"), false, "内覧調整の駅は薄い（網の道が無い）");
  assert.equal(t.nodes.get("pickup")?.n, 20);
  assert.equal(t.nodes.get("pickup")?.reached, 4);
  assert.deepEqual(t.nodes.get("pickup")?.byConv, { reached: 3, next: { applying: 1, estimate: 1, proposing: 1 } }, "会話で数えた申込（同じ会話の2番は1つ）");
}

// 並べ方: 木の1つ目（3段目）＋駅の段で埋める・同じ駅は1つ・終わりは道にしない・k=3 で止める・k の外に申込への1手（案1）
{
  const r = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" })!;
  assert.equal(r.at.node.key, "pickup:cost > question");
  assert.deepEqual(brief(r), [
    ["estimate", "tree", 4, 6, 3, 2, "pickup>estimate>proposing>applying", 3, 0.595, 1],
    ["proposing", "station", 11, 20, 11, 1, "pickup>proposing>applying", 2, 0.833, 1],
    ["viewing_arrange", "station", 2, 20, 2, 0, "pickup>viewing_arrange", null, null, 0],
    ["applying", "apply", 1, 20, 1, 1, "pickup>applying", 1, 1, 1],
  ], "木の1つ目＝見積（この通で一番多い）・駅の段は 提案 11 → 見積（同じ駅は飛ばす）→ 内覧調整 2・k の外に申込への1手（駅の段の申込の枝 1番）");
  assert.deepEqual(r.here, { station: "pickup", n: 20, convs: 19, reached: 4, reachedConvs: 3 }, "今の駅の番と会話・実際の申込（番と会話）");
  assert.equal(MAP_TREE_ROUTES_K, 3);
  assert.equal(r.routes.some((x) => x.via.startsWith("end:")), false, "失注・まだ は道にしない");
  // 案2: 1手先の駅の次に一番多い駅（終わりは除く）・申込の道と節の無い駅は無し
  assert.deepEqual(r.routes.map((x) => x.then), [
    { station: "proposing", n: 5, of: 7 }, { station: "applying", n: 5, of: 6 }, null, null,
  ], "見積の駅の次は 提案 5/7・提案の駅の次は 申込 5/6（失注 1 は除く）・内覧調整は節が無い・申込の道は無し");
  // 案の前（9ef1c3ace の道）: apply・then を false にすると k 本だけ・then は無し
  const before = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { apply: false, then: false })!;
  assert.deepEqual(brief(before), brief(r)!.slice(0, 3), "案の前は k 本だけ");
  assert.ok(before.routes.every((x) => x.then === null));
  assert.deepEqual(mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { then: false })!.routes.map((x) => [x.via, x.then]), [["estimate", null], ["proposing", null], ["viewing_arrange", null], ["applying", null]], "then だけ外せる");
  // k を変える: 4 で申込（1手の道）まで（k の内＝足さない）・5 でも道は4つ（候補が尽きる）・1 は木の1つ目と k の外の申込・0 と負は出さない・5 を超えない
  const k = (n: number) => mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { k: n })?.routes.map((x) => x.via) ?? null;
  const ks = (n: number) => mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { k: n })?.routes.map((x) => x.src) ?? null;
  assert.deepEqual(k(4), ["estimate", "proposing", "viewing_arrange", "applying"]);
  assert.deepEqual(ks(4), ["tree", "station", "station", "station"], "k の内に申込があれば足さない");
  const ap = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { k: 4 })!.routes[3];
  assert.deepEqual([ap.src, ap.n, ap.of, ap.reached, ap.reachedConvs, ap.path, ap.steps, ap.pPath, ap.then], ["station", 1, 20, 1, 1, ["pickup", "applying"], 1, 1, null], "申込は1手の道（積は 1）");
  assert.deepEqual(k(3), k(4), "k=3 は k の外に申込を足して同じ駅の並び");
  assert.deepEqual(ks(3), ["tree", "station", "station", "apply"]);
  assert.deepEqual(k(5), k(4), "候補が尽きたら k より少ない");
  assert.deepEqual(k(99), k(5), `k は ${MAP_TREE_ROUTES_K_MAX} まで`);
  assert.equal(MAP_TREE_ROUTES_K_MAX, 5);
  assert.deepEqual(k(1), ["estimate", "applying"]);
  assert.deepEqual(ks(1), ["tree", "apply"]);
  assert.deepEqual(k(2.7), ["estimate", "proposing", "applying"], "小数は切り捨て");
  assert.equal(k(0), null);
  assert.equal(k(-1), null);
  assert.deepEqual(k(Number.NaN), k(3), "読めない k は既定の 3");
  assert.deepEqual(mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { k: 1, apply: false })!.routes.map((x) => x.via), ["estimate"], "apply を外すと k 本だけ");
}

// 上の段へ戻した番・駅だけの番・場面なしの番: 木の1つ目は読めた節から（駅だけの番は駅の段だけ）
{
  const back = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "thanks" })!;
  assert.deepEqual([back.at.node.key, back.at.backoff], ["pickup:cost", true], "薄い通は場面へ戻す");
  assert.deepEqual(brief(back)!.map((x) => x.slice(0, 4)), [["proposing", "tree", 5, 9], ["estimate", "station", 4, 20], ["viewing_arrange", "station", 2, 20], ["applying", "apply", 1, 20]], "場面の節の1つ目＝提案");
  const st = mapTreeRoutesAt(t, { station: "pickup" })!;
  assert.equal(st.at.node.depth, 1);
  assert.deepEqual(brief(st)!.map((x) => x.slice(0, 2)), [["proposing", "station"], ["estimate", "station"], ["viewing_arrange", "station"], ["applying", "apply"]], "駅だけの番は木の1つ目を出さない（駅の段と同じ物を2回数えない）");
  const other = mapTreeRoutesAt(t, { station: "pickup", scene: null, ck: "question" })!;
  assert.deepEqual(brief(other)!.map((x) => x.slice(0, 6)), [["proposing", "tree", 6, 11, 6, 1], ["estimate", "station", 4, 20, 3, 2], ["viewing_arrange", "station", 2, 20, 2, 0], ["applying", "apply", 1, 20, 1, 1]], "場面なしの節の1つ目＝提案（駅の段の提案は同じ駅で飛ばす）");
  // 駅に申込の枝が無い駅は k の外に足さない（見積の駅は 提案 5・申込 2 で k 本に申込が入る・k=1 は提案だけ）
  assert.deepEqual(mapTreeRoutesAt(t, { station: "estimate" }, { k: 1 })!.routes.map((x) => [x.via, x.src]), [["proposing", "station"], ["applying", "apply"]], "見積の駅にも申込の枝（2番・薄い枝でも枝）");
  assert.deepEqual(mapTreeRoutesAt(t, { station: "estimate" })!.routes.map((x) => [x.via, x.src]), [["proposing", "station"], ["applying", "station"]], "k の内に申込があれば足さない");
  // 1手で申込の駅: 木の1つ目が申込・駅の段も申込だけ＝道は1つ
  const pr = mapTreeRoutesAt(t, { station: "proposing", scene: "cost", ck: "question" })!;
  assert.deepEqual(brief(pr), [["applying", "tree", 5, 6, 5, 5, "proposing>applying", 1, 1, 5]], "失注の枝は道にしない");
}

// 出さない番
{
  assert.equal(mapTreeRoutesAt(t, { station: MAP_TREE_APPLY }), null, "申込から先");
  assert.equal(mapTreeRoutesAt(t, { station: "won" }), null);
  assert.equal(mapTreeRoutesAt(t, { station: "inquiry", scene: "cost", ck: "question" }), null, "駅の節が無い");
  assert.equal(mapTreeRoutesAt(t, { station: null }), null);
  assert.equal(mapTreeRoutesAt(t, { station: "" }), null);
  assert.equal(mapTreeRoutesAt(t, { station: "hearing", scene: "cost", ck: "question" }), null, "次の駅が全部終わり＝道が1つも無い");
  assert.equal(mapTreeRoutesLineOf(t, null), null);
}

// 自己点検: どの駅・どの段でも道の形が崩れない（道は 今の駅 → 1手先 → … → 申込・道が無ければ1手先で止める・木の1つ目は先頭だけ・
//   k の外の申込の1手は 駅に申込の枝があって k 本に申込が無い時だけ・最後に1つ・その次は 1手先の駅の節の次の一番多い駅）
{
  let seen = 0, applied = 0;
  for (const node of t.nodes.values()) {
    if (node.depth > 3) continue;
    const where = node.depth === 1 ? { station: node.station } : node.depth === 2 ? { station: node.station, scene: node.scene } : { station: node.station, scene: node.scene, ck: node.ck };
    for (const kk of [1, 3, 5]) {
      const r = mapTreeRoutesAt(t, where, { k: kk });
      if (!r) continue;
      seen++;
      const inK = r.routes.filter((x) => x.src !== "apply");
      assert.ok(inK.length >= 1 && inK.length <= kk, "k 通りまで（k の外の申込の1手は別）");
      const ext = r.routes.filter((x) => x.src === "apply");
      const stNode = t.nodes.get(node.station)!;
      assert.equal(ext.length, stNode.next[MAP_TREE_APPLY] && !inK.some((x) => x.via === MAP_TREE_APPLY) ? 1 : 0, "k の外の申込は 枝があって k 本に申込が無い時だけ");
      if (ext.length) { applied++; assert.ok(r.routes[r.routes.length - 1].src === "apply" && ext[0].via === MAP_TREE_APPLY && inK.length === kk, "最後に1つ・k 本が埋まった時だけ"); }
      assert.equal(new Set(r.routes.map((x) => x.via)).size, r.routes.length, "同じ駅は1つ");
      r.routes.forEach((x, i) => {
        assert.equal(x.path[0], node.station, "道は今の駅から");
        assert.equal(x.path[1], x.via, "2つ目は1手先");
        assert.equal(x.steps === null, x.pPath === null, "手数と積は一緒に有る／無い");
        if (x.steps !== null) {
          assert.equal(x.path[x.path.length - 1], MAP_TREE_APPLY, "道は申込で終わる");
          assert.equal(x.steps, x.path.length - 1);
          assert.ok(x.pPath! > 0 && x.pPath! <= 1);
        } else assert.equal(x.path.length, 2, "網の道が無い候補は1手先で止める");
        assert.ok(x.n >= 1 && x.n <= x.of && x.reached <= x.n && x.convs <= x.n);
        if (x.src === "tree") assert.equal(i, 0, "木の1つ目は先頭だけ");
        if (i > 0) assert.ok(x.src === "station" || x.src === "apply");
        const vn = t.nodes.get(x.via);
        if (x.via === MAP_TREE_APPLY || !vn) assert.equal(x.then, null, "申込の道・節の無い駅は その次 なし");
        else if (x.then) {
          assert.ok(!x.then.station.startsWith("end:"), "その次 に終わりを出さない");
          assert.deepEqual([x.then.n, x.then.of], [vn.next[x.then.station][0], vn.n], "その次 は1手先の駅の節の数");
          for (const [kk2, v] of Object.entries(vn.next)) if (!kk2.startsWith("end:")) assert.ok(v[0] <= x.then.n, "その次 は一番多い駅");
        }
        assert.deepEqual(mapTreeRouteSecondsOf(x), [...new Set([x.path[2], x.then?.station].filter((s): s is string => !!s))], "2手目の候補は 網の2手目＋その次（同じ駅は1つ）");
      });
      const st = r.routes.filter((x) => x.src === "station");
      for (let i = 1; i < st.length; i++) assert.ok(st[i - 1].n >= st[i].n, "駅の段は番の多い順");
    }
  }
  assert.ok(seen >= 10 && applied >= 3, "自己点検が十分な番を見た（k の外の申込も）");
}

// 1行: 数だけ・勧めない・今の駅の実際の申込と並べる・k の外の申込の1手（案1）は最後の番号・その次（案2）は網の2手目と違う時だけ・
//   長すぎる時は後ろの道から その次 を外す→網の道を外す→後ろの道を落とす（1つ目と k の外の申込は残す）→ k の外の申込を落とす
{
  const r = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" })!;
  const head = "逆算の道（竹内さん本人の番・数だけ・どの道で進めるかはあなたが会話を読んで決める）: ";
  const r1 = "①見積へ（この通の次 67%・4番/3会話・申込まで 1会話 33%）", w1 = "→提案→申込（網の割合の積 59.5%）";
  const r2 = "②提案へ（駅の次 55%・11番/11会話・申込まで 1会話 9%）", w2 = "→申込（網の割合の積 83.3%）";
  const r3 = "③内覧調整へ（駅の次 10%・2番/2会話・申込まで 0会話 0%）", w3 = "→網に申込への太い道なし";
  const r4 = "④申込へ（駅の次 5%・1番/1会話・申込まで 1会話 100%）";
  const here = "｜今の駅（ピックアップ）の申込まで 3会話 16%（19会話）";
  const full = `${head}${r1}${w1}／${r2}${w2}／${r3}${w3}／${r4}${here}`;
  const l = mapTreeRoutesLineOf(t, r, { names: NAMES })!;
  assert.equal(l.line, full, "その次 は網の2手目と同じ駅（見積→提案・提案→申込）なので書かない");
  assert.deepEqual({ ...l, line: "" }, { line: "", k: 4, tree: 1, toApply: 3, ways: 2, apply: 1, then: 0 });
  assert.ok(full.length <= MAP_TREE_ROUTES_LINE_MAX);
  assert.equal(MAP_TREE_ROUTES_LINE_MAX, 350);
  assert.equal(l.line.includes("cv-"), false, "会話 id は出ない");
  assert.equal(l.line.includes("失注"), false, "終わりは道にしない");
  for (const w of ["おすすめ", "勧めます", "すべき", "一番良い", "選んでください"]) assert.equal(l.line.includes(w), false, `勧める字を出さない: ${w}`);
  // 案の前（9ef1c3ace の道）の1行は 12/28 16時台と1字も同じ
  const old = mapTreeRoutesLineOf(t, mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { apply: false, then: false }), { names: NAMES })!;
  assert.deepEqual(old, { line: `${head}${r1}${w1}／${r2}${w2}／${r3}${w3}${here}`, k: 3, tree: 1, toApply: 2, ways: 2, apply: 0, then: 0 });
  // 駅の想定の1行が次の駅の割合を出す番は、同じ割合を2回並べない
  const ns = mapTreeRoutesLineOf(t, r, { names: NAMES, withShare: false })!;
  assert.equal(ns.line, `${head}①見積へ（4番/3会話・申込まで 1会話 33%）${w1}／②提案へ（11番/11会話・申込まで 1会話 9%）${w2}／③内覧調整へ（2番/2会話・申込まで 0会話 0%）${w3}／④申込へ（1番/1会話・申込まで 1会話 100%）${here}`);
  // その次（案2）: 網の2手目と違う駅の時は1手先の括弧の中に書く（作り物: 見積の次に多い駅を内覧調整にした道）
  const rt: MapTreeRoutes = { ...r, routes: r.routes.map((x, i) => (i === 0 ? { ...x, then: { station: "viewing_arrange", n: 2, of: 7 } } : x)) };
  const r1t = "①見積へ（この通の次 67%・4番/3会話・申込まで 1会話 33%・その次 内覧調整 29%）";
  const lt = mapTreeRoutesLineOf(t, rt, { names: NAMES })!;
  assert.deepEqual(lt, { line: `${head}${r1t}${w1}／${r2}${w2}／${r3}${w3}／${r4}${here}`, k: 4, tree: 1, toApply: 3, ways: 2, apply: 1, then: 1 });
  assert.deepEqual(mapTreeRoutesLineOf(t, rt, { names: NAMES, maxLen: lt.line.length - 1 }), { ...l }, "縮める時は その次 を一番先に外す");
  // 縮める順: ③の網 → ②の網 → ①の網 → ③を落とす → ②を落とす（①と k の外の申込は残す）→ 申込を落とす → それでも長ければ出さない
  const at = (max: number) => mapTreeRoutesLineOf(t, r, { names: NAMES, maxLen: max });
  const s1 = `${head}${r1}${w1}／${r2}${w2}／${r3}／${r4}${here}`;
  assert.deepEqual(at(full.length - 1), { line: s1, k: 4, tree: 1, toApply: 3, ways: 2, apply: 1, then: 0 }, "まず後ろの道の網の道を外す（道が無い印も外す・申込の1手は網の道を持たない）");
  const s2 = `${head}${r1}${w1}／${r2}／${r3}／${r4}${here}`;
  assert.deepEqual(at(s1.length - 1), { line: s2, k: 4, tree: 1, toApply: 3, ways: 1, apply: 1, then: 0 });
  const s3 = `${head}${r1}／${r2}／${r3}／${r4}${here}`;
  assert.deepEqual(at(s2.length - 1), { line: s3, k: 4, tree: 1, toApply: 3, ways: 0, apply: 1, then: 0 });
  const s4 = `${head}${r1}／${r2}／③申込へ（駅の次 5%・1番/1会話・申込まで 1会話 100%）${here}`;
  assert.deepEqual(at(s3.length - 1), { line: s4, k: 3, tree: 1, toApply: 3, ways: 0, apply: 1, then: 0 }, "次に後ろの道を落とす（k の外の申込の1手は残す）");
  const s5 = `${head}${r1}／②申込へ（駅の次 5%・1番/1会話・申込まで 1会話 100%）${here}`;
  assert.deepEqual(at(s4.length - 1), { line: s5, k: 2, tree: 1, toApply: 2, ways: 0, apply: 1, then: 0 });
  const s6 = `${head}${r1}${here}`;
  assert.deepEqual(at(s5.length - 1), { line: s6, k: 1, tree: 1, toApply: 1, ways: 0, apply: 0, then: 0 }, "1つ目しか残らない時に申込の1手を落とす");
  assert.equal(at(s6.length - 1), null, "道1つでも入らなければ出さない");
  // 名前を渡さない時は木の名前（無ければ id）・申込は「申込」
  const raw = mapTreeRoutesLineOf(t, mapTreeRoutesAt(t, { station: "proposing" }))!;
  assert.ok(raw.line.includes("①申込へ（駅の次 83%・5番/5会話・申込まで 5会話 100%）"), raw.line);
  assert.equal(raw.line.includes("applying"), false);
  assert.deepEqual({ ...raw, line: "" }, { line: "", k: 1, tree: 0, toApply: 1, ways: 0, apply: 0, then: 0 }, "申込への1手は網の道に数えない・k の内の申込は k の外に足さない");
  // 実際の長さ: k=5 でも 1行の上限に入る（道を外して）
  const k5 = mapTreeRoutesLineOf(t, mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { k: 5 }), { names: NAMES })!;
  assert.ok(k5 && k5.line.length <= MAP_TREE_ROUTES_LINE_MAX && k5.k >= 3, "k=5 も上限の中");
}

// 会話の数が無い古い木（byConv の無い晩・追客の枝）: 番で数えて「番」と書く（会話で数えたと言わない）・道の並びは同じ
{
  const detail = mapTreeQualityRow(b, "2026-12-28", BUILT).detail as { nodes: Array<Record<string, unknown>> };
  const old = mapTreeOf({ ...detail, nodes: detail.nodes.map(({ byConv: _b, ...x }) => x) }, { nowMs: NOW, mapFp: FP })!;
  assert.ok(old, "会話の数の無い木も読める");
  const ro = mapTreeRoutesAt(old, { station: "pickup", scene: "cost", ck: "question" })!;
  assert.deepEqual(ro.routes.map((x) => [x.via, x.reachedConvs]), [["estimate", null], ["proposing", null], ["viewing_arrange", null], ["applying", null]]);
  assert.equal(ro.here.reachedConvs, null);
  const lo = mapTreeRoutesLineOf(old, ro, { names: NAMES })!;
  assert.equal(lo.line, "逆算の道（竹内さん本人の番・数だけ・どの道で進めるかはあなたが会話を読んで決める）: "
    + "①見積へ（この通の次 67%・4番/3会話・申込まで 2番 50%）→提案→申込（網の割合の積 59.5%）／②提案へ（駅の次 55%・11番/11会話・申込まで 1番 9%）→申込（網の割合の積 83.3%）／"
    + "③内覧調整へ（駅の次 10%・2番/2会話・申込まで 0番 0%）→網に申込への太い道なし／④申込へ（駅の次 5%・1番/1会話・申込まで 1番 100%）｜今の駅（ピックアップ）の申込まで 4番 20%（20番）");
  // 形の崩れた会話の数は木ごと読まない（数の読み違いを材料にしない）
  assert.equal(mapTreeOf({ ...detail, nodes: detail.nodes.map((x, i) => (i ? x : { ...x, byConv: { reached: "1", next: {} } })) }, { nowMs: NOW, mapFp: FP }), null);
  assert.equal(mapTreeOf({ ...detail, nodes: detail.nodes.map((x, i) => (i ? x : { ...x, byConv: { reached: 1, next: { a: null } } })) }, { nowMs: NOW, mapFp: FP }), null);
}

// スイッチ: 既定 off・名前は MAP_TREE_ROUTES_LINE（呼び出しに直書き＝関所 stage-coverage が数える）
{
  assert.equal(mapTreeRoutesLineOn({}), false, "既定 off");
  assert.equal(mapTreeRoutesLineOn({ MAP_TREE_ROUTES_LINE: "on" }), true);
  assert.equal(mapTreeRoutesLineOn({ MAP_TREE_LINE: "on" }), false, "木の1行のスイッチとは別");
  const src = readFileSync(join(__dirname, "..", "map-tree-routes.ts"), "utf8");
  assert.ok(src.includes('stagedOnGlobal("MAP_TREE_ROUTES_LINE", env)'), "名前は直書き");
  assert.equal(MAP_TREE_ROUTES_MARK, "map_tree_routes");
}

// 根拠の印（逆算の道:<道の数>:<木の1つ目の数>:<申込まで道がある数>:<k の外の申込の1手>:<その次を書いた数>）
{
  assert.equal(mapTreeRoutesEvidenceOf({ k: 3, tree: 1, toApply: 2 }), `${MAP_TREE_ROUTES_EVIDENCE}3:1:2:0:0`);
  assert.equal(mapTreeRoutesEvidenceOf({ k: 4, tree: 1, toApply: 3, apply: 1, then: 2 }), `${MAP_TREE_ROUTES_EVIDENCE}4:1:3:1:2`);
  assert.equal(mapTreeRoutesCountOf(mapTreeRoutesEvidenceOf({ k: 3, tree: 1, toApply: 2 })), 3);
  assert.equal(mapTreeRoutesCountOf(mapTreeRoutesEvidenceOf({ k: 4, tree: 1, toApply: 3, apply: 1, then: 2 })), 4);
  assert.equal(mapTreeRoutesCountOf(`${MAP_TREE_ROUTES_EVIDENCE}5:0:5`), 5, "12/28 16時台の形（3つの数）も読める");
  assert.equal(mapTreeRoutesCountOf(`${MAP_TREE_ROUTES_EVIDENCE}6:0:6:1:4`), 6, "k=5 と k の外の申込の1手");
  assert.equal(mapTreeRoutesCountOf(`${MAP_TREE_ROUTES_EVIDENCE}0:0:0`), 0, "道 0 は印にしない");
  assert.equal(mapTreeRoutesCountOf(`${MAP_TREE_ROUTES_EVIDENCE}7:0:0`), 0, "上限を超える数は読まない");
  const l = mapTreeRoutesLineOf(t, mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }), { names: NAMES })!;
  assert.equal(mapTreeRoutesEvidenceOf(l), `${MAP_TREE_ROUTES_EVIDENCE}4:1:3:1:0`, "1行の数がそのまま根拠になる");
  assert.equal(mapTreeRoutesCountOf(`${MAP_TREE_ROUTES_EVIDENCE}x`), 0);
  assert.equal(mapTreeRoutesCountOf("木の節:3:t:2"), 0, "別の根拠");
  assert.equal(mapTreeRoutesCountOf(""), 0);
}

// 物差し: 実際の1手先・2手先が候補に入るか（候補の無い番・次の駅の分からない番は数えない）
{
  const r = mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" })!;
  assert.deepEqual(mapTreeRoutesCoverOf(r, "estimate", "proposing"), { hop1: true, hop2: true }, "見積→提案 は①の道どおり");
  assert.deepEqual(mapTreeRoutesCoverOf(r, "estimate", "applying"), { hop1: true, hop2: false }, "見積→申込 は①の道（見積→提案）と違う");
  assert.deepEqual(mapTreeRoutesCoverOf(r, "applying", null), { hop1: true, hop2: null }, "k=3 に申込は無いが k の外の申込の1手（案1）で入る・2手先が無い番は数えない");
  assert.deepEqual(mapTreeRoutesCoverOf(mapTreeRoutesAt(t, { station: "pickup", scene: "cost", ck: "question" }, { apply: false }), "applying", null), { hop1: false, hop2: null }, "案1 の前は入らない");
  assert.deepEqual(mapTreeRoutesCoverOf(r, "viewing_arrange", "viewed"), { hop1: true, hop2: false }, "網の道が無い候補は2手目を持たない");
  assert.deepEqual(mapTreeRoutesCoverOf(r, null, null), { hop1: null, hop2: null });
  assert.deepEqual(mapTreeRoutesCoverOf(null, "estimate", "proposing"), { hop1: null, hop2: null }, "候補の無い番は数えない");
  // 案2: 2手目は 網の2手目 と その次（1手先の駅の次に一番多い駅）の両方（作り物: 見積の次に多い駅を内覧調整にした道）
  const rt: MapTreeRoutes = { ...r, routes: r.routes.map((x, i) => (i === 0 ? { ...x, then: { station: "viewing_arrange", n: 2, of: 7 } } : x)) };
  assert.deepEqual(mapTreeRouteSecondsOf(rt.routes[0]), ["proposing", "viewing_arrange"]);
  assert.deepEqual(mapTreeRouteSecondsOf(r.routes[0]), ["proposing"], "同じ駅は1つ");
  assert.deepEqual(mapTreeRouteSecondsOf(r.routes[3]), [], "申込の道は2手目が無い");
  assert.deepEqual(mapTreeRoutesCoverOf(rt, "estimate", "viewing_arrange"), { hop1: true, hop2: true }, "その次で当たる");
  assert.deepEqual(mapTreeRoutesCoverOf(rt, "estimate", "proposing"), { hop1: true, hop2: true }, "網の2手目でも当たる");
  assert.deepEqual(mapTreeRoutesCoverOf(rt, "proposing", "viewing_arrange"), { hop1: true, hop2: false }, "2手目は1手先が当たった道だけで見る");
}

// 会話 id は道にも入らない
{
  const all = [...t.nodes.values()].filter((x) => x.depth <= 3).map((x) => mapTreeRoutesAt(t, { station: x.station, scene: x.scene ?? undefined, ck: x.ck ?? undefined }, { k: 5 }));
  assert.equal(JSON.stringify(all).includes("cv-"), false);
}

// 2026-12-28 #2003（竹内さんの OK 問い 5a11a98c・KB 008d55cd）: 会話で数えた申込を表の列 by_conv に移した晩も、列から付けた木の道と1行は detail の節の木と同じ
//   （移しても逆算の道は1字も変わらない）。列の行は同じ組（作った時刻が同じ・時刻の書き方は表の +00:00 でも同じ）・形の合う物だけ。付けない木は番の数に戻る
{
  const moved = mapTreeQualityRow(b, "2026-12-28", BUILT, { byConvIn: MAP_TREE_BY_CONV_IN_TABLE }).detail;
  const tm = mapTreeOf(moved, { nowMs: NOW, mapFp: FP })!;
  assert.ok(tm && tm.byConvIn === MAP_TREE_BY_CONV_IN_TABLE && [...tm.nodes.values()].every((x) => x.byConv === undefined), "印を読み・節に byConv が無い");
  assert.equal("byConvIn" in t, false, "印の無い木（今まで）には付けない");
  const pgTime = BUILT.replace(".000Z", "+00:00");
  const recs = mapTreeNodeRecordsOf(b, { day: "2026-12-28", builtAt: BUILT }).rows.map((r) => ({ key: r.key, built_at: pgTime, by_conv: r.by_conv }));
  const w = mapTreeWithByConvRows(tm, recs);
  assert.equal(w.attached, t.nodes.size, "厚い節の全部に付く");
  const ats = [...t.nodes.values()].filter((x) => x.depth <= 3).map((x) => ({ station: x.station, scene: x.scene ?? undefined, ck: x.ck ?? undefined }));
  const lineOf = (tr: MapTreeRead) => ats.map((at) => mapTreeRoutesLineOf(tr, mapTreeRoutesAt(tr, at), { names: NAMES })?.line ?? null);
  assert.ok(lineOf(t).some((l) => l !== null && /申込まで \d+会話/.test(l)), "前提: 会話で数えた申込（申込まで N会話）が1行に出ている");
  assert.deepEqual(lineOf(w.tree), lineOf(t), "列から付けた木の1行は detail の節の木と同じ");
  assert.deepEqual(ats.map((at) => brief(mapTreeRoutesAt(w.tree, at))), ats.map((at) => brief(mapTreeRoutesAt(t, at))), "道も同じ");
  assert.ok(lineOf(tm).every((l) => l === null || !/申込まで \d+会話/.test(l)) && lineOf(tm).some((l) => l !== null && /申込まで \d+番/.test(l)), "付けない木は会話の数が無い（申込まで N番＝番の数に戻る）");
  assert.ok(lineOf(tm).every((l, i) => (l === null) === (lineOf(t)[i] === null)), "付けなくても1行が出る番は同じ（落ちない）");
  // 合わない行は付けない: 別の組（作った時刻が違う）・形の違う by_conv・NULL（追客の枝）・鍵の無い行
  assert.equal(mapTreeWithByConvRows(tm, recs.map((r) => ({ ...r, built_at: "2026-12-27T13:00:00+00:00" }))).attached, 0, "別の晩の組は付けない");
  const bad = [{ ...recs[0], by_conv: { reached: "1", next: {} } }, { ...recs[1], by_conv: null }, { built_at: pgTime, by_conv: recs[2].by_conv }, "x", null];
  assert.equal(mapTreeWithByConvRows(tm, bad).attached, 0, "形の違う行は付けない");
  assert.equal(mapTreeWithByConvRows(tm, null).tree, tm, "行が無ければ元の木のまま");
  const one = mapTreeWithByConvRows(tm, [recs[0]]);
  assert.equal(one.attached, 1);
  assert.equal(one.tree.nodes.get(recs[0].key)?.byConv?.reached, (recs[0].by_conv as { reached: number }).reached);
  assert.equal(tm.nodes.get(recs[0].key)?.byConv, undefined, "元の木は書き換えない");
}
console.log("map-tree-routes: ok");
