// npx tsx app/lib/__tests__/map-tree-route-fit.test.ts
// 2026-12-29 作業員W1（台帳 #2003・KB 5c06b451・3b3bacfb の手5）: 道の当てはめ（app/lib/map-tree-route-fit.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 道＝今の駅の次の駅の全部（k 本に絞らない・終わりは道にしない）／分け方＝当てはまりそう（今の節の割合 5% 以上）・
//   数で外せる（今の節が 10番以上で 0・親の段もあって 0 の時だけ・申込への道は外さない＝統括役 12/29 20時台の決め）・少ない（それ以外＝薄い節・駅の段だけの番・親の段にある道は外さない）／
//   並べ方（当てはまりそう＝今の節の番の順・少ない／数で外せる＝駅の段の番の順）／詳しく書く道＝頭から k 本＋上限の外の申込への1手（当てはまりそうの時だけ）／
//   1行は数だけ・外す訳は1回・縮める順（その次→申込まで→詳しく書く道を名前に→名前を数に→外す訳）・1つ目と申込への1手は最後まで残す／
//   根拠の印は数えられる・壊れた根拠は 0／物差しの読み（実際の次の駅がどこに入ったか）／会話 id は出ない
import assert from "node:assert/strict";
import { buildMapTree, mapTreeQualityRow, type MapTreeRow } from "../../../scripts/lib/map-tree";
import { MAP_TREE_APPLY } from "../map-tree-key";
import { mapTreeOf, type MapTreeNames, type MapTreeRead } from "../map-tree-read";
import { mapTreeRoutesAt, mapTreeThenOf } from "../map-tree-routes";
import {
  MAP_TREE_ROUTE_FIT_DETAIL, MAP_TREE_ROUTE_FIT_EVIDENCE, MAP_TREE_ROUTE_FIT_LINE_MAX, MAP_TREE_ROUTE_FIT_MARK, MAP_TREE_ROUTE_FIT_NAMES, MAP_TREE_ROUTE_FIT_NEVER_OUT, MAP_TREE_ROUTE_FIT_OUT_MIN_N, MAP_TREE_ROUTE_FIT_SHARE,
  mapTreeRouteFitAt, mapTreeRouteFitClassOf, mapTreeRouteFitCountOf, mapTreeRouteFitDetailOf, mapTreeRouteFitEvidenceOf, mapTreeRouteFitLineOf, mapTreeRouteFitOn, mapTreeRouteFitWhereOf,
  type MapTreeRouteFit,
} from "../map-tree-route-fit";
import { stationExpectMapFpOf } from "../station-expect";
import { MAIN_ROUTE, ROUTE_NODES } from "../apply-route-map";
import { SWITCH_TARGET_MARK } from "../../../scripts/lib/exam-snapshot-need";
import { FLOW_PLACEMENT } from "../../../scripts/lib/flow-placement";
import { MAP_STATION_MARKS } from "../../../scripts/lib/map-axis-table";

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const rep = (n: number, f: (i: number) => MapTreeRow): MapTreeRow[] => Array.from({ length: n }, (_, i) => f(i));
// 作り物の木（会話 id は「cv-」で始める＝1行に入らない事を確かめる）
const rows: MapTreeRow[] = [
  // A＝pickup:cost > question（24番・24会話）: 提案 12（うち申込まで 3）・見積 6・申込 2・気に入り 1（4%＝線より下）・失注 3
  ...rep(24, (i) => R({
    conv: `cv-q${i}`,
    later: i < 12 ? ["proposing"] : i < 18 ? ["estimate"] : i === 20 ? ["interested"] : [],
    stage: i < 3 || i === 18 || i === 19 ? "applied" : i >= 21 ? "lost" : "open",
  })),
  // B＝pickup:cost > thanks（4番＝薄い）: 内覧調整 4（親の段 pickup:cost にだけ数が入る）
  ...rep(4, (i) => R({ conv: `cv-t${i}`, ck: "thanks", later: ["viewing_arrange"] })),
  // D＝pickup:cost > request（6番＝厚いが 10番より少ない）: 提案 6
  ...rep(6, (i) => R({ conv: `cv-d${i}`, ck: "request", later: ["proposing"] })),
  // C＝pickup の場面なし（10番）: ヒアリング 10（pickup:cost の段には無い）
  ...rep(10, (i) => R({ conv: `cv-c${i}`, scene: "other", later: ["hearing"] })),
  // その次の数: 提案の駅は申込へ 6・見積の駅は内覧調整へ 5・提案へ 1・気に入りの駅は全部失注（次の駅が無い）
  ...rep(6, (i) => R({ conv: `cv-p${i}`, station: "proposing", later: ["applying"], stage: "applied" })),
  ...rep(6, (i) => R({ conv: `cv-e${i}`, station: "estimate", later: i < 5 ? ["viewing_arrange"] : ["proposing"] })),
  ...rep(5, (i) => R({ conv: `cv-i${i}`, station: "interested", stage: "lost" })),
  // 申込の駅（5番・提案へ戻る）: 節も次の駅もあるが申込から先は出さない／申込の道の「その次」は書かない
  ...rep(5, (i) => R({ conv: `cv-y${i}`, station: MAP_TREE_APPLY, later: ["proposing"] })),
];
const FP = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
const BUILT = "2026-12-29T13:00:00.000Z";
const NOW = Date.parse(BUILT) + 3_600_000;
const t: MapTreeRead = mapTreeOf(mapTreeQualityRow(buildMapTree(rows, { mapFp: FP }), "2026-12-29", BUILT).detail, { nowMs: NOW, mapFp: FP })!;
assert.ok(t, "作り物の木が読める");
const NAMES: MapTreeNames = {
  station: (id) => ({ pickup: "ピックアップ", proposing: "提案", estimate: "見積", viewing_arrange: "内覧調整", hearing: "ヒアリング", interested: "気に入り" } as Record<string, string>)[id] ?? id,
};
const brief = (f: MapTreeRouteFit | null) => f && f.paths.map((x) => [x.via, x.cls, x.n, x.of, x.pn, x.pof, x.sn]);
const A = { station: "pickup", scene: "cost", ck: "question" };

// 前提の数（木の節そのまま・この試験の数の出どころ）
{
  assert.equal(t.nodes.get("pickup:cost > question")?.n, 24);
  assert.equal(t.nodes.has("pickup:cost > thanks"), false, "B は薄い（4番）＝木に無い");
  assert.equal(t.nodes.get("pickup:cost")?.n, 34);
  assert.equal(t.nodes.get("pickup")?.n, 44);
  assert.equal(MAP_TREE_ROUTE_FIT_SHARE, 0.05);
  assert.equal(MAP_TREE_ROUTE_FIT_OUT_MIN_N, 10);
  assert.equal(MAP_TREE_ROUTE_FIT_DETAIL, 3);
  assert.equal(MAP_TREE_ROUTE_FIT_LINE_MAX, 350);
  assert.equal(MAP_TREE_ROUTE_FIT_MARK, "map_tree_routes_fit");
}

// スイッチ: 既定 off・on で on
{
  assert.equal(mapTreeRouteFitOn({}), false, "既定 off");
  assert.equal(mapTreeRouteFitOn({ MAP_TREE_ROUTES_FIT: "on" }), true);
  assert.equal(mapTreeRouteFitOn({ MAP_TREE_ROUTES_LINE: "on" }), false, "逆算の道のスイッチでは on にならない");
}

// つなぎの名簿（壊す試しで試験の無かった3つ）: 試験の印の表・流れの手（④ 木の材料・手5 が正本の並びに入ったら置き場所は統括役が決める）・地図の軸の印
{
  assert.equal(SWITCH_TARGET_MARK.MAP_TREE_ROUTES_FIT, MAP_TREE_ROUTE_FIT_MARK, "試験の脚で on にした時に数える印");
  assert.equal(FLOW_PLACEMENT.MAP_TREE_ROUTES_FIT, "tree", "流れの手（逆算の道と同じ ④）");
  assert.ok(MAP_STATION_MARKS.includes(MAP_TREE_ROUTE_FIT_MARK), "地図の軸（駅で引く行）の印");
}

// 分け方（道1本）: 線ちょうどは当てはまりそう・外すのは 10番以上で 0 かつ親の段もあって 0 の時だけ
{
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 1, of: 20, pn: 3 }), "fit", "5% ちょうどは当てはまりそう");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 1, of: 21, pn: 3 }), "few", "5% より下は少ない");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 10, pn: 0 }), "out", "10番で 0・親も 0 は数で外せる");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 9, pn: 0 }), "few", "9番の節からは外さない（薄い）");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 30, pn: 2 }), "few", "親の段にある道は外さない");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 30, pn: null }), "few", "親の段が無い（駅の段）時は外さない");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 0, pn: 0 }), "few", "番の無い節は外さない");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 2, of: 30, pn: 3 }, { share: 0.1 }), "few", "線は引数で替えられる（物差しの比べ）");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 15, pn: 0 }, { outMinN: 20 }), "few", "外す番の線も引数で替えられる");
}

// 申込への道は数だけでは外さない（統括役 12/29 20時台の決め「申込へ直に行く道は、数だけでは「外せる」にしないでください（「少ない」に留める）」・この形を止める）:
//   外す数の形（今の節 10番以上で 0・親の段もあって 0）でも申込は 少ない。ほかの道の外す線は今のまま。替えられるのは物差しで決めの前の形を数える時だけ（neverOut）
{
  assert.deepEqual(MAP_TREE_ROUTE_FIT_NEVER_OUT, [MAP_TREE_APPLY], "数で外さない道は申込への道だけ");
  assert.equal(mapTreeRouteFitClassOf({ via: MAP_TREE_APPLY, n: 0, of: 10, pn: 0 }), "few", "10番で 0・親も 0 でも申込は少ない");
  assert.equal(mapTreeRouteFitClassOf({ via: MAP_TREE_APPLY, n: 0, of: 500, pn: 0 }, { outMinN: 1, share: 0.9 }), "few", "線を替えても申込は外さない");
  assert.equal(mapTreeRouteFitClassOf({ via: MAP_TREE_APPLY, n: 2, of: 24, pn: 2 }), "fit", "申込の当てはまりそうはそのまま");
  assert.equal(mapTreeRouteFitClassOf({ via: "hearing", n: 0, of: 10, pn: 0 }), "out", "同じ数のほかの道は外す");
  assert.equal(mapTreeRouteFitClassOf({ via: MAP_TREE_APPLY, n: 0, of: 10, pn: 0 }, { neverOut: [] }), "out", "決めの前の形（物差しだけ）は申込も外す");
  // C（場面なし・お客様の通 10番）: 今の節も親の段（場面なし 10番）も申込 0＝外す数の形。ほかの 0 の道は外し、申込は少ない（並べ方は少ないの駅の段の番の順）
  const at = { station: "pickup", scene: "other", ck: "question" };
  const f = mapTreeRouteFitAt(t, at)!;
  assert.equal(f.at.node.depth, 3, "お客様の通の節");
  const ap = f.paths.find((x) => x.via === MAP_TREE_APPLY)!;
  assert.deepEqual([ap.cls, ap.n, ap.of, ap.pn, ap.pof], ["few", 0, 10, 0, 10], "外す数の形でも申込は少ない");
  assert.deepEqual(f.paths.filter((x) => x.cls === "out").map((x) => x.via), ["proposing", "estimate", "viewing_arrange", "interested"], "ほかの 0 の道は今の線で外す（駅の段の番の順）");
  assert.ok(f.paths.filter((x) => x.cls === "out").every((x) => x.n === 0 && x.of === 10 && x.pn === 0), "外した道は申込と同じ数の形");
  assert.deepEqual(mapTreeRouteFitAt(t, at, { neverOut: [] })!.paths.find((x) => x.via === MAP_TREE_APPLY)!.cls, "out", "決めの前の形なら申込も外していた（この試験の前提）");
  const ln = mapTreeRouteFitLineOf(t, f, { names: NAMES })!;
  assert.ok(/／少ない: 申込｜|／少ない: 申込／/.test(ln.line), `申込は 少ない に書く: ${ln.line}`);
  assert.ok(!/数で外せる[^｜]*申込/.test(ln.line), `申込は 数で外せる に書かない: ${ln.line}`);
  assert.deepEqual(mapTreeRouteFitWhereOf(f, MAP_TREE_APPLY), { cls: "few", detail: false }, "物差しの読みも 少ない（申込へ直に外した は 0）");
}

// A（一番細かい節・24番）: 道は駅の次の駅の全部（終わりは道にしない）・分けと並べ方
{
  const f = mapTreeRouteFitAt(t, A)!;
  assert.equal(f.at.node.key, "pickup:cost > question");
  assert.equal(f.at.backoff, false);
  assert.deepEqual(brief(f), [
    ["proposing", "fit", 12, 24, 18, 34, 18],
    ["estimate", "fit", 6, 24, 6, 34, 6],
    [MAP_TREE_APPLY, "fit", 2, 24, 2, 34, 2],
    ["viewing_arrange", "few", 0, 24, 4, 34, 4],
    ["interested", "few", 1, 24, 1, 34, 1],
    ["hearing", "out", 0, 24, 0, 34, 10],
  ], "当てはまりそう（今の節の番の順）→少ない（駅の段の番の順）→数で外せる・申込は8%で当てはまりそう・気に入りは4%で少ない・内覧調整は親の段にあるので少ない・ヒアリングは今の節と親の段の両方で 0");
  const st = t.nodes.get("pickup")!;
  assert.deepEqual(f.paths.map((x) => x.via).sort(), Object.keys(st.next).filter((k) => !k.startsWith("end:")).sort(), "道＝駅の次の駅の全部（失注は道にしない）");
  assert.equal(f.stop, 3, "止まり・失注は今の節の失注 3");
  assert.deepEqual(f.here, { station: "pickup", n: 44, convs: 44, reached: 5, reachedConvs: 5 });
  const p = f.paths[0];
  assert.deepEqual([p.convs, p.reached, p.reachedConvs], [12, 3, 3], "提案の道の会話・申込まで（番と会話）");
  assert.deepEqual(p.then, mapTreeThenOf(t, "proposing"), "その次は逆算の道と同じ出どころ");
  assert.deepEqual(p.then, { station: MAP_TREE_APPLY, n: 6, of: 6 });
  assert.equal(f.paths.find((x) => x.via === MAP_TREE_APPLY)!.then, null, "申込の道にその次は無い");
  // 逆算の道（k=3）は同じ今の節から 3本＋申込＝当てはめは k 本に絞らない
  const rk = mapTreeRoutesAt(t, A)!;
  assert.ok(f.paths.length > rk.routes.length, "当てはめは逆算の道より多くの道を見る");
  // その次を作らない
  assert.ok(mapTreeRouteFitAt(t, A, { then: false })!.paths.every((x) => x.then === null));
}

// 薄い節（B）は上の段へ戻す・親の段（駅）にある道は外さない・申込への1手は上限の外でも詳しく書く
{
  const f = mapTreeRouteFitAt(t, { station: "pickup", scene: "cost", ck: "thanks" })!;
  assert.equal(f.at.node.key, "pickup:cost");
  assert.equal(f.at.backoff, true);
  assert.deepEqual(brief(f), [
    ["proposing", "fit", 18, 34, 18, 44, 18],
    ["estimate", "fit", 6, 34, 6, 44, 6],
    ["viewing_arrange", "fit", 4, 34, 4, 44, 4],
    [MAP_TREE_APPLY, "fit", 2, 34, 2, 44, 2],
    ["hearing", "few", 0, 34, 10, 44, 10],
    ["interested", "few", 1, 34, 1, 44, 1],
  ], "ヒアリングは今の節で 0 でも親の段（駅）にある＝外さない");
  assert.deepEqual(mapTreeRouteFitDetailOf(f).map((x) => x.via), ["proposing", "estimate", "viewing_arrange", MAP_TREE_APPLY], "頭から3本＋上限の外の申込への1手");
  assert.deepEqual(mapTreeRouteFitDetailOf(f, 1).map((x) => x.via), ["proposing", MAP_TREE_APPLY]);
  assert.deepEqual(mapTreeRouteFitDetailOf(f, 0).map((x) => x.via), [MAP_TREE_APPLY], "k=0 でも申込への1手は詳しく");
  const ln = mapTreeRouteFitLineOf(t, f, { names: NAMES })!;
  assert.ok(ln.line.includes("今の節＝この場面 34番/34会話（細かい段は本人の番が少ない・止まり・失注 9%）"), ln.line);
  assert.ok(ln.line.includes("④申込へ（6%）"), "申込への1手は4本目でも詳しく");
  assert.ok(!ln.line.includes("数で外せる"), "外す道が無い番は書かない");
  assert.equal(ln.detail, 4);
}

// 駅の段だけの番（場面なし）: 親の段が無い＝外さない・申込は 5% より下なので少ない（当てはまりそうの時だけ詳しく書く）
{
  const f = mapTreeRouteFitAt(t, { station: "pickup" })!;
  assert.equal(f.at.node.depth, 1);
  assert.ok(f.paths.every((x) => x.cls !== "out" && x.pn === null && x.pof === null), "駅の段からは外さない");
  assert.deepEqual(f.paths.filter((x) => x.cls === "few").map((x) => x.via), [MAP_TREE_APPLY, "interested"], "申込 2/44・気に入り 1/44 は少ない");
  assert.ok(!mapTreeRouteFitDetailOf(f).some((x) => x.via === MAP_TREE_APPLY), "少ない申込は詳しく書かない");
}

// 厚いが 10番より少ない節（D・6番）: 0 の道は全部少ない（外さない）・名前は4つまで
{
  const f = mapTreeRouteFitAt(t, { station: "pickup", scene: "cost", ck: "request" })!;
  assert.equal(f.at.node.key, "pickup:cost > request");
  assert.deepEqual(f.paths.map((x) => [x.via, x.cls]), [
    ["proposing", "fit"], ["hearing", "few"], ["estimate", "few"], ["viewing_arrange", "few"], [MAP_TREE_APPLY, "few"], ["interested", "few"],
  ], "少ないは駅の段の番の順（ヒアリング 10・見積 6・内覧調整 4・申込 2・気に入り 1）");
  const ln = mapTreeRouteFitLineOf(t, f, { names: NAMES })!;
  assert.ok(ln.line.includes(`／少ない: ヒアリング・見積・内覧調整・申込 ほか1｜`), ln.line);
  assert.equal(MAP_TREE_ROUTE_FIT_NAMES, 4);
}

// 出さない: 駅が無い・申込から先・駅の節が無い・次の駅が終わりだけ
{
  assert.equal(mapTreeRouteFitAt(t, { station: null }), null);
  assert.equal(mapTreeRouteFitAt(t, { station: "" }), null);
  assert.ok(t.nodes.get(MAP_TREE_APPLY)?.next.proposing, "申込の駅にも節と次の駅がある（この試験の前提）");
  assert.equal(mapTreeRouteFitAt(t, { station: MAP_TREE_APPLY }), null, "申込から先は出さない");
  assert.equal(mapTreeRouteFitAt(t, { station: "won" }), null);
  assert.equal(mapTreeRouteFitAt(t, { station: "hearing" }), null, "節の無い駅");
  assert.equal(mapTreeRouteFitAt(t, { station: "interested" }), null, "次の駅が終わりだけの駅は道が無い");
  assert.equal(mapTreeRouteFitLineOf(t, null), null);
  assert.equal(mapTreeRouteFitDetailOf(null).length, 0);
}

// 1行（A）: 数だけ・外す訳は1回・会話 id は入らない・割合を出さない形
const fA = mapTreeRouteFitAt(t, A)!;
const FULL = "道の当てはめ（竹内さん本人の番・数だけ・当てはまるかはあなたが会話と把握を読んで決める）: "
  + "今の節＝この通 24番/24会話（止まり・失注 13%）"
  + "／当てはまりそう ①提案へ（50%・申込まで 3会話 25%・その次 申込 100%）②見積へ（25%・申込まで 0会話 0%・その次 内覧調整 83%）③申込へ（8%）"
  + "／少ない: 内覧調整・気に入り"
  + "／数で外せる（この通 0/24・この場面 0/34）: ヒアリング"
  + "｜今の駅（ピックアップ）の申込まで 5会話 11%（44会話）";
{
  const ln = mapTreeRouteFitLineOf(t, fA, { names: NAMES })!;
  assert.equal(ln.line, FULL);
  assert.deepEqual([ln.fit, ln.few, ln.out, ln.depth, ln.detail, ln.then], [3, 2, 1, 3, 3, 2]);
  assert.ok(!ln.line.includes("cv-"), "会話 id は入らない");
  assert.ok(!/(勧め|おすすめ|べき)/.test(ln.line), "勧めない");
  const ns = mapTreeRouteFitLineOf(t, fA, { names: NAMES, withShare: false })!;
  assert.ok(ns.line.includes("①提案へ（申込まで 3会話 25%・その次 申込 100%）") && ns.line.includes("③申込へ／"), "割合を出さない形（駅の想定と同じ番）: 申込の道は括弧なし");
  assert.ok(!ns.line.includes("（50%"), ns.line);
  // 名前を渡さない時は木の名前（無ければ id）
  assert.ok(mapTreeRouteFitLineOf(t, fA)!.line.includes("申込へ（8%）"), "申込は終わりの名");
  // 当てはまりそうが無い番は「なし」と書く（線を上げた時）
  const none = mapTreeRouteFitLineOf(t, mapTreeRouteFitAt(t, A, { share: 0.9 }), { names: NAMES })!;
  assert.ok(none.line.includes("／当てはまりそう なし／少ない: "), none.line);
  assert.equal(none.fit, 0);
}

// 縮める順（構造）: その次 → 申込まで → 詳しく書く道を名前に → 少ないを数に → 外すを数に → 外す訳 → 出さない。1つ目と申込への1手は最後まで詳しく
{
  const feat = (l: string) => {
    const fit = l.slice(l.indexOf("／当てはまりそう"), l.indexOf("／少ない"));
    return [
      (fit.match(/その次 /g) ?? []).length,
      (fit.match(/申込まで /g) ?? []).length,
      (fit.match(/[①②③④⑤⑥]/g) ?? []).length,
      l.includes("／少ない: 2本") ? 0 : 1,
      l.includes(": 1本｜") ? 0 : 1,
      l.includes("数で外せる（") ? 1 : 0,
    ];
  };
  const seq: string[] = [];
  for (let m = FULL.length; m > 0; m--) {
    const l = mapTreeRouteFitLineOf(t, fA, { names: NAMES, maxLen: m });
    const s = l ? l.line : "null";
    if (seq[seq.length - 1] !== s) seq.push(s);
    if (!l) break;
    assert.ok(l.line.length <= m, "上限の内");
    assert.ok(l.line.includes("①提案へ") && /[②③]申込へ/.test(l.line), `1つ目と申込への1手は詳しく: ${l.line}`);
  }
  assert.equal(seq[seq.length - 1], "null", "それでも長ければ出さない");
  let lastStep = -1;
  for (let i = 1; i < seq.length - 1; i++) {
    const a = feat(seq[i - 1]), b = feat(seq[i]);
    const dec = a.map((x, j) => x - b[j]);
    const steps = dec.map((d, j) => (d > 0 ? j : -1)).filter((j) => j >= 0);
    assert.equal(steps.length, 1, `1回に1つだけ縮める: ${seq[i]}`);
    assert.ok(dec.every((d) => d >= 0), "戻らない");
    assert.ok(steps[0] >= lastStep, `縮める順: ${steps[0]} は ${lastStep} の後`);
    lastStep = steps[0];
  }
  assert.ok(seq.some((s) => s.includes("②申込へ（8%）・ほかに 見積")), "見積は名前だけになり、申込への1手は詳しいまま");
  assert.ok(seq.some((s) => s.includes("／少ない: 2本")) && seq.some((s) => s.includes("／数で外せる: 1本")), "名前を数にする段がある");
}

// 根拠と印
{
  assert.equal(mapTreeRouteFitEvidenceOf({ fit: 3, few: 2, out: 1, depth: 3, detail: 3, then: 2 }), `${MAP_TREE_ROUTE_FIT_EVIDENCE}3:2:1:3:3:2`);
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:3:2:1:3:3:2"), 6, "並べた道の数");
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:0:1:0:1:0:0"), 1, "当てはまりそうが無くても並べた道があれば印");
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:0:0:0:1:0:0"), 0);
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:x:1:0"), 0, "壊れた根拠は 0");
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:2:-1:0"), 0, "負の数は壊れた根拠（足して 1 になっても数えない）");
  assert.equal(mapTreeRouteFitCountOf("道の当てはめ:2"), 0);
  assert.equal(mapTreeRouteFitCountOf("逆算の道:3:1:2:1:2"), 0, "ほかの根拠は数えない");
  const ln = mapTreeRouteFitLineOf(t, fA, { names: NAMES })!;
  assert.equal(mapTreeRouteFitCountOf(mapTreeRouteFitEvidenceOf(ln)), 6);
}

// 物差しの読み: 実際の次の駅がどこに入ったか
{
  assert.deepEqual(mapTreeRouteFitWhereOf(fA, "proposing"), { cls: "fit", detail: true });
  assert.deepEqual(mapTreeRouteFitWhereOf(fA, MAP_TREE_APPLY), { cls: "fit", detail: true });
  assert.deepEqual(mapTreeRouteFitWhereOf(fA, "viewing_arrange"), { cls: "few", detail: false });
  assert.deepEqual(mapTreeRouteFitWhereOf(fA, "hearing"), { cls: "out", detail: false });
  assert.deepEqual(mapTreeRouteFitWhereOf(fA, "viewed"), { cls: "none", detail: false }, "駅の道に無い次の駅");
  assert.equal(mapTreeRouteFitWhereOf(fA, null), null);
  assert.equal(mapTreeRouteFitWhereOf(null, "proposing"), null);
}
console.log("map-tree-route-fit: ok");
