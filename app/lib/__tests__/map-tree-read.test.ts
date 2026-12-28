// npx tsx app/lib/__tests__/map-tree-read.test.ts
// 2026-12-28 作業員W1（台帳 #2004 ④）: 地図の木を読む純関数（app/lib/map-tree-read.ts）の試験（作り物の行だけ・お客様の文は入れない）
//   構造を見る: 夜の木（quality_daily の detail と晩の json）を同じ厚い節だけにそろえて読む／版・地図の駅の指紋・作った時刻・古さ・形が合わない木は読まない／
//   今の番の節を 駅 → 駅:場面 → お客様の通 の順に細かく引き、薄い段は上の段へ戻す（分からない段は引かない・場面なし・通なし）／
//   鍵は「駅:場面」と「駅 > 場面」の両方を受ける／本人の一手は3段目の下の厚い4段目だけ・番の多い順（同じ番は名の順）／
//   1行は数だけ・勧めない・長すぎる時は一手→道→次の駅の順に落とす／会話 id が木にも1行にも入らない／このファイルは map-tree-key だけを読む
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildMapTree, mapTreeQualityRow, type MapTreeRow } from "../../../scripts/lib/map-tree";
import { mapTreeJsonOf } from "../../../scripts/map-tree-build";
import { MAP_TREE_NO_SCENE, MAP_TREE_V, mapTreeThick, type MapTreeNode } from "../map-tree-key";
import {
  MAP_TREE_EVIDENCE, MAP_TREE_LINE_MAX, MAP_TREE_OUT_OF_SCOPE, MAP_TREE_READ_EVIDENCE, MAP_TREE_SWITCH,
  mapTreeEvidenceOf, mapTreeLineOn, mapTreeMarkOf, mapTreeReadEvidenceOf, mapTreeReadOf,
  mapTreeActsAt, mapTreeBestFrom, mapTreeLineOf, mapTreeNodeAt, mapTreeNodeOfKey, mapTreeOf, type MapTreeNames, type MapTreeRead,
} from "../map-tree-read";
import { STATION_EXPECT_LINE_MAX, STATION_EXPECT_OUT_OF_SCOPE, stationExpectMapFpOf } from "../station-expect";
import { MAIN_ROUTE, ROUTE_NODES } from "../apply-route-map";

const T0 = Date.parse("2026-12-01T00:00:00.000Z");
const R = (o: Partial<MapTreeRow> & { conv: string }): MapTreeRow => ({
  atMs: T0, station: "pickup", scene: "cost", ck: "question", nck: "thanks", act: "reply:answer", actOwn: true,
  actKind: "reply", aixType: null, later: [], stage: "open", ap30: false, direction: "前進", linked: true, ...o,
});
const rep = (n: number, f: (i: number) => MapTreeRow): MapTreeRow[] => Array.from({ length: n }, (_, i) => f(i));
// 作り物の木（会話 id は「cv-」で始める＝木にも1行にも入らない事を確かめる）
const rows: MapTreeRow[] = [
  // pickup:cost > question > reply:answer（6番・6会話）: 4番は提案へ・2番はまだ（1番は返事の窓が開いている）
  ...rep(6, (i) => R({ conv: `cv-a${i}`, later: i < 4 ? ["proposing"] : [], nck: i === 4 ? "thanks" : i === 5 ? null : i === 3 ? "question" : "thanks" })),
  // pickup:cost > question > aix:property_send（6番・3会話）: 見積へ3・提案へ3・返事は質問4・返事なし2
  ...rep(6, (i) => R({ conv: `cv-b${Math.floor(i / 2)}`, act: "aix:property_send", actKind: "aix", aixType: "property_send", later: i < 3 ? ["estimate"] : ["proposing"], nck: i < 4 ? "question" : "silent" })),
  // pickup:cost > question > reply:wait（2番＝薄い・一手に出さない）
  ...rep(2, (i) => R({ conv: `cv-w${i}`, act: "reply:wait" })),
  // pickup:cost > thanks（3番＝薄い・上の段へ戻す）
  ...rep(3, (i) => R({ conv: `cv-t${i}`, ck: "thanks", later: ["proposing"] })),
  // pickup:（場面なし）> question（5番・5会話）
  ...rep(5, (i) => R({ conv: `cv-o${i}`, scene: "other", later: ["proposing"] })),
  // proposing（6番）: 5番が申込へ・1番は失注
  ...rep(6, (i) => R({ conv: `cv-p${i}`, station: "proposing", later: i < 5 ? ["applying"] : [], stage: i < 5 ? "open" : "lost" })),
  // estimate（5番・10日後）: 3番が申込へ（薄い枝）・2番はまだ
  ...rep(5, (i) => R({ conv: `cv-e${i}`, station: "estimate", atMs: T0 + 10 * 86_400_000, later: i < 3 ? ["applying"] : [] })),
];
const FP = stationExpectMapFpOf(ROUTE_NODES, MAIN_ROUTE);
const BUILT = "2026-12-28T13:00:00.000Z";
const NOW = Date.parse(BUILT) + 3_600_000;
const b = buildMapTree(rows, { mapFp: FP });
const detail = mapTreeQualityRow(b, "2026-12-28", BUILT).detail;
const json: unknown = JSON.parse(mapTreeJsonOf(b, BUILT, { rows: "file" }));
const NAMES: MapTreeNames = {
  station: (id) => ({ pickup: "ピックアップ", proposing: "提案", estimate: "見積" } as Record<string, string>)[id] ?? id,
  act: (a) => ({ "reply:answer": "答える返信", "aix:property_send": "AIX 物件を送る" } as Record<string, string>)[a] ?? a,
  kind: (k) => ({ thanks: "お礼・了承", question: "質問", silent: "返事なし" } as Record<string, string>)[k] ?? k,
};

// 読む: detail と晩の json は同じ厚い節だけ・本人の節だけ・指紋と版と古さと形
{
  assert.equal(b.mapFp, FP, "書き手が入れた指紋が木に入る");
  assert.equal((detail as { mapFp?: unknown }).mapFp, FP, "quality_daily の detail にも指紋");
  const t = mapTreeOf(detail, { nowMs: NOW, mapFp: FP })!;
  assert.ok(t, "今の地図の指紋で読める");
  const tj = mapTreeOf(json, { nowMs: NOW, mapFp: FP })!;
  assert.ok(tj, "晩の json（全部の節）も読める");
  const thick = b.nodes.filter((x) => mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)).map((x) => x.key).sort();
  assert.deepEqual([...t.nodes.keys()].sort(), thick, "detail は厚い節だけ");
  assert.deepEqual([...tj.nodes.keys()].sort(), thick, "json の薄い節は読む時に落とす（detail と同じ節）");
  assert.ok(b.nodes.some((x) => !mapTreeThick(x.n, x.convs, b.thinN, b.thinConvs)), "作り物の木に薄い節がある（落とす事を確かめられる）");
  assert.equal(t.v, MAP_TREE_V);
  assert.equal(t.builtAt, BUILT);
  assert.deepEqual(t.record, { from: "2026-12-01", to: "2026-12-11", rows: rows.length, convs: new Set(rows.map((r) => r.conv)).size });
  assert.equal(mapTreeOf(detail, { nowMs: NOW })?.mapFp, FP, "指紋を渡さなければ指紋を見ない");
  assert.equal(mapTreeOf(detail, { nowMs: NOW, mapFp: "f0" }), null, "地図の駅が違う木は読まない");
  assert.equal(mapTreeOf(mapTreeQualityRow(buildMapTree(rows), "2026-12-28", BUILT).detail, { nowMs: NOW, mapFp: FP }), null, "指紋の無い木は指紋を渡すと読まない");
  assert.equal(mapTreeOf({ ...detail, v: "map-tree@0" }, { nowMs: NOW }), null, "版が違う");
  assert.equal(mapTreeOf(detail, { nowMs: Date.parse(BUILT) + 37 * 3_600_000 }), null, "36時間を超えた木は読まない");
  assert.ok(mapTreeOf(detail, { nowMs: Date.parse(BUILT) + 37 * 3_600_000, maxAgeHours: null }), "試験の写しは時刻を見ない");
  assert.equal(mapTreeOf(detail, { nowMs: Date.parse(BUILT) - 3_600_000 }), null, "今より先に作った木（時計のずれ）は読まない");
  assert.equal(mapTreeOf({ ...detail, built_at: "x" }, { nowMs: NOW }), null, "作った時刻が読めない");
  assert.equal(mapTreeOf({ ...detail, thinN: 0 }, { nowMs: NOW }), null, "線が読めない");
  assert.equal(mapTreeOf({ ...detail, nodes: "x" }, { nowMs: NOW }), null);
  assert.equal(mapTreeOf(null, { nowMs: NOW }), null);
  assert.equal(mapTreeOf([], { nowMs: NOW }), null);
  const nodes = (detail as { nodes: MapTreeNode[] }).nodes;
  assert.equal(mapTreeOf({ ...detail, nodes: [...nodes, { ...nodes[0], depth: 5 }] }, { nowMs: NOW }), null, "形が違う節が1つでもあれば読まない");
  assert.equal(mapTreeOf({ ...detail, nodes: [...nodes, { ...nodes[0], next: { x: [1, 2] } }] }, { nowMs: NOW }), null, "次の駅の数は [番, 申込まで, 会話]");
  assert.equal(mapTreeOf({ ...detail, network: { ...(detail as { network: object }).network, best: [{ from: "pickup" }] } }, { nowMs: NOW }), null, "道の形が違う");
  // 磨いた従業員の節（#2002 が入れる）は今は読まない
  const pol = mapTreeOf({ ...detail, nodes: [...nodes, { ...nodes[0], key: "pickup:polished", origin: "polished_staff" }] }, { nowMs: NOW })!;
  assert.ok(pol);
  assert.equal(pol.nodes.has("pickup:polished"), false, "本人の節だけ");
  // 会話 id は木にも読んだ物にも入らない
  assert.equal(JSON.stringify(detail).includes("cv-"), false);
  assert.equal(JSON.stringify(json).includes("cv-"), false);
  assert.equal(JSON.stringify([...t.nodes.values()]).includes("cv-"), false);
}

const t: MapTreeRead = mapTreeOf(detail, { nowMs: NOW, mapFp: FP })!;

// 今の番の節: 細かい段から上の段へ戻す・分からない段は引かない
{
  const at = (w: Parameters<typeof mapTreeNodeAt>[1]) => { const h = mapTreeNodeAt(t, w); return h && { key: h.node.key, depth: h.node.depth, want: h.want, backoff: h.backoff }; };
  assert.deepEqual(at({ station: "pickup", scene: "cost", ck: "question" }), { key: "pickup:cost > question", depth: 3, want: 3, backoff: false });
  assert.deepEqual(at({ station: "pickup", scene: "cost", ck: "thanks" }), { key: "pickup:cost", depth: 2, want: 3, backoff: true }, "薄い通は場面へ戻す");
  assert.deepEqual(at({ station: "pickup", scene: "rare", ck: "question" }), { key: "pickup", depth: 1, want: 3, backoff: true }, "場面の節が無ければ駅へ戻す");
  assert.deepEqual(at({ station: "pickup", scene: "cost", ck: null }), { key: "pickup:cost", depth: 2, want: 3, backoff: true }, "通なし（続けて送った番）の節が薄い");
  assert.deepEqual(at({ station: "pickup", scene: "other", ck: "question" }), { key: `pickup:${MAP_TREE_NO_SCENE} > question`, depth: 3, want: 3, backoff: false }, "other は場面なしの節");
  assert.deepEqual(at({ station: "pickup", scene: null, ck: "question" }), { key: `pickup:${MAP_TREE_NO_SCENE} > question`, depth: 3, want: 3, backoff: false }, "null も場面なし");
  assert.deepEqual(at({ station: "pickup", scene: "cost" }), { key: "pickup:cost", depth: 2, want: 2, backoff: false }, "通が分からない番は場面で止める（戻したと言わない）");
  assert.deepEqual(at({ station: "pickup" }), { key: "pickup", depth: 1, want: 1, backoff: false }, "場面が分からない番は駅で止める");
  assert.deepEqual(at({ station: " pickup ", scene: " cost ", ck: "question" }), { key: "pickup:cost > question", depth: 3, want: 3, backoff: false }, "前後の空白");
  assert.equal(at({ station: "inquiry", scene: "cost", ck: "question" }), null, "駅の節が無い");
  assert.equal(at({ station: null }), null);
  assert.equal(at({ station: "" }), null);
}

// 鍵で引く: 「駅:場面」と「駅 > 場面」の両方・深い鍵は木の字のまま・薄い節は無い
{
  assert.equal(mapTreeNodeOfKey(t, "pickup:cost")?.key, "pickup:cost");
  assert.equal(mapTreeNodeOfKey(t, "pickup > cost")?.key, "pickup:cost", "#1964 の書き方も同じ節");
  assert.equal(mapTreeNodeOfKey(t, " pickup:cost > question ")?.key, "pickup:cost > question");
  assert.equal(mapTreeNodeOfKey(t, "pickup > cost > question"), null, "3段目は木の字（駅:場面 > 通）だけ");
  assert.equal(mapTreeNodeOfKey(t, "pickup:cost > thanks"), null, "薄い節");
  assert.equal(mapTreeNodeOfKey(t, "pickup"), t.nodes.get("pickup"));
  assert.equal(mapTreeNodeOfKey(t, 3), null);
}

// 本人の一手: 3段目の下の厚い4段目・番の多い順（同じ番は名の順）・返事と次の駅は多い順
{
  const q = t.nodes.get("pickup:cost > question")!;
  const acts = mapTreeActsAt(t, q);
  assert.deepEqual(acts.map((a) => [a.act, a.n, a.convs]), [["aix:property_send", 6, 3], ["reply:answer", 6, 6]], "薄い reply:wait は出さない・同じ番は名の順");
  assert.deepEqual(acts[1].reply, [["thanks", 4], ["question", 1], ["（窓が開いている）", 1]]);
  assert.deepEqual(acts[1].next, [["proposing", 4], ["end:open", 2]]);
  assert.deepEqual(acts[0].next, [["estimate", 3], ["proposing", 3]], "同じ番は駅の名の順");
  assert.equal(mapTreeActsAt(t, q, 1).length, 1);
  assert.deepEqual(mapTreeActsAt(t, t.nodes.get("pickup:cost")!), [], "3段目でない節は一手を並べない");
}

// 申込への一番太い道（木の網のまま）
{
  assert.deepEqual(mapTreeBestFrom(t, "pickup"), { from: "pickup", path: ["pickup", "proposing", "applying"], steps: 2, p: 0.568 });
  assert.deepEqual(mapTreeBestFrom(t, "proposing"), { from: "proposing", path: ["proposing", "applying"], steps: 1, p: 0.833 });
  assert.equal(mapTreeBestFrom(t, "estimate"), null, "申込への枝が薄い駅は道が無い");
  assert.equal(mapTreeBestFrom(t, null), null);
}

// 1行: 数だけ・勧めない・名前は呼ぶ側・長すぎる時は一手→道→次の駅の順に落とす
{
  assert.deepEqual(MAP_TREE_OUT_OF_SCOPE, STATION_EXPECT_OUT_OF_SCOPE, "申込から先の駅は #1964 と同じ");
  assert.equal(MAP_TREE_LINE_MAX, STATION_EXPECT_LINE_MAX);
  const head = "地図の木（竹内さん本人の記録 12/1〜12/11・数だけ・どの一手もあなたが会話を読んで決める）: ";
  const l = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES })!;
  assert.equal(l.line, `${head}この駅・この場面・このお客様の通の本人 14番/11会話／次の駅: 提案 50%・まだ 29%・見積 21%／`
    + "この通の本人の一手（多い順・勧める順ではない）: AIX 物件を送る（6番）→お客様 質問 67%・次 見積 50%、答える返信（6番）→お客様 お礼・了承 80%・次 提案 67%／"
    + "申込への一番太い道（駅の枝の割合の積）: ピックアップ→提案→申込 56.8%");
  assert.deepEqual({ ...l, line: "" }, { line: "", key: "pickup:cost > question", depth: 3, want: 3, backoff: false, acts: 2, best: true, next: true });
  assert.ok(l.line.length <= MAP_TREE_LINE_MAX);
  assert.equal(l.line.includes("cv-"), false, "会話 id は出ない");
  for (const w of ["おすすめ", "勧めます", "すべき", "一番良い"]) assert.equal(l.line.includes(w), false, `勧める字を出さない: ${w}`);
  // 上の段へ戻した番（訳と段を書く・一手は並べない）
  const bk = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "thanks" }, { names: NAMES })!;
  assert.equal(bk.line, `${head}〔上の段へ戻した・このお客様の通は本人の番が少ない・この駅・この場面の本人 17番/14会話〕／次の駅: 提案 59%・まだ 24%・見積 18%／`
    + "申込への一番太い道（駅の枝の割合の積）: ピックアップ→提案→申込 56.8%");
  assert.deepEqual([bk.depth, bk.want, bk.backoff, bk.acts], [2, 3, true, 0]);
  const b1 = mapTreeLineOf(t, { station: "pickup", scene: "rare", ck: "question" }, { names: NAMES })!;
  assert.ok(b1.line.startsWith(`${head}〔上の段へ戻した・この場面は本人の番が少ない・この駅の本人 22番/19会話〕／次の駅: 提案 68%・`), b1.line);
  // 名前を渡さない時: 駅は木に入れた名前（#2004 ④・書き手が今の地図から）・申込と終わりは日本語・一手とお客様の通は id のまま（名前の無い古い木は下の t3）
  const raw = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" })!;
  assert.ok(raw.line.includes(`次の駅: ${ROUTE_NODES.proposing.name} 50%・まだ 29%・${ROUTE_NODES.estimate.name} 21%`), raw.line);
  assert.ok(raw.line.includes("aix:property_send（6番）→お客様 question 67%"), raw.line);
  assert.ok(!raw.best || raw.line.includes(`${ROUTE_NODES.pickup.name}→${ROUTE_NODES.proposing.name}→申込 56.8%`), raw.line);
  // 駅の想定（#1964）の1行が同じ番に出る時は次の駅を並べない
  const nn = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES, withNext: false })!;
  assert.equal(nn.line.includes("次の駅:"), false);
  assert.equal(nn.next, false);
  assert.equal(nn.acts, 2);
  // 道を何通り並べるかを #2003 が決める時は道を出さない
  const nbst = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES, withBest: false })!;
  assert.equal(nbst.line.includes("申込への一番太い道"), false);
  assert.deepEqual([nbst.best, nbst.next, nbst.acts], [false, true, 2]);
  assert.equal(mapTreeLineOf(t, { station: "estimate" }, { withNext: false, withBest: false }), null, "出す物が無い番は出さない");
  // 道の無い駅（estimate）・一手が1つ
  const es = mapTreeLineOf(t, { station: "estimate", scene: "cost", ck: "question" }, { names: NAMES })!;
  assert.equal(es.line, `${head}この駅・この場面・このお客様の通の本人 5番/5会話／次の駅: 申込 60%・まだ 40%／この通の本人の一手（多い順・勧める順ではない）: 答える返信（5番）→お客様 お礼・了承 100%・次 申込 60%`);
  assert.deepEqual([es.acts, es.best], [1, false]);
  // 長すぎる時: 一手を後ろから→道→次の駅の順に落とす・それでも長ければ出さない
  const one = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES, maxLen: l.line.length - 1 })!;
  assert.deepEqual([one.acts, one.best, one.next], [1, true, true]);
  assert.ok(one.line.includes("AIX 物件を送る（6番）") && !one.line.includes("答える返信（6番）"), "番の多い順の後ろから落とす");
  const noBest = `${head}この駅・この場面・このお客様の通の本人 14番/11会話／次の駅: 提案 50%・まだ 29%・見積 21%`;
  const nb = mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES, maxLen: noBest.length })!;
  assert.equal(nb.line, noBest);
  assert.deepEqual([nb.acts, nb.best, nb.next], [0, false, true]);
  assert.equal(mapTreeLineOf(t, { station: "pickup", scene: "cost", ck: "question" }, { names: NAMES, maxLen: head.length + 5 }), null, "頭と節だけは出さない");
  // 出さない番
  assert.equal(mapTreeLineOf(t, { station: "applying" }), null, "申込から先");
  assert.equal(mapTreeLineOf(t, { station: "won" }), null);
  assert.equal(mapTreeLineOf(t, { station: "inquiry", scene: "cost", ck: "question" }), null, "駅の節が無い");
  assert.equal(mapTreeLineOf(t, { station: undefined }), null);
}

// 2026-12-28 #2004 ④: 駅の名前は木に入れた物（書き手が今の地図から・指紋で守る）＝呼ぶ側が駅の名前を渡さない時に使う。名前の無い古い木は id のまま
{
  const t2 = mapTreeOf(detail, { nowMs: NOW, mapFp: FP })!;
  assert.equal(t2.names.pickup, ROUTE_NODES.pickup.name, "木に駅の名前");
  assert.equal(t2.names.proposing, ROUTE_NODES.proposing.name);
  const l2 = mapTreeLineOf(t2, { station: "pickup", scene: "cost", ck: "question" }, { names: { act: NAMES.act, kind: NAMES.kind } })!;
  assert.ok(l2.line.includes(`次の駅: ${ROUTE_NODES.proposing.name} 50%・まだ 29%・${ROUTE_NODES.estimate.name} 21%`), l2.line);
  const t3 = mapTreeOf({ ...(detail as Record<string, unknown>), names: undefined }, { nowMs: NOW, mapFp: FP })!;
  assert.deepEqual(t3.names, {});
  assert.ok(mapTreeLineOf(t3, { station: "pickup", scene: "cost", ck: "question" })!.line.includes("次の駅: proposing 50%"), "名前の無い木は id のまま");
  const t4 = mapTreeOf({ ...(detail as Record<string, unknown>), names: { pickup: 3, proposing: "", estimate: "見積" } }, { nowMs: NOW, mapFp: FP })!;
  assert.deepEqual(t4.names, { estimate: "見積" }, "形の違う名前は入れない");
}

// 根拠と印（#2004 ④）: 1行の根拠 → 材料の印 map_tree（読んだ段）・読みの根拠 → digest の mtt と時間切れ（届いたかを番ごとに数える）
{
  const ev = mapTreeEvidenceOf({ depth: 3, backoff: false, acts: 2 });
  assert.equal(ev, `${MAP_TREE_EVIDENCE}3:t:2`);
  assert.equal(mapTreeMarkOf(ev), 3);
  assert.equal(mapTreeEvidenceOf({ depth: 1, backoff: true, acts: 0 }), `${MAP_TREE_EVIDENCE}1:b:0`);
  assert.equal(mapTreeMarkOf(`${MAP_TREE_EVIDENCE}2:b:0`), 2);
  assert.equal(mapTreeMarkOf(`${MAP_TREE_EVIDENCE}x`), 1, "読めない時は 1");
  assert.equal(mapTreeReadEvidenceOf({ ms: 312.4, ok: true, timeout: false, cached: false }), `${MAP_TREE_READ_EVIDENCE}312:1`);
  assert.equal(mapTreeReadEvidenceOf({ ms: 1500, ok: false, timeout: true, cached: false }), `${MAP_TREE_READ_EVIDENCE}1500:0:t`);
  assert.equal(mapTreeReadEvidenceOf({ ms: 0, ok: true, timeout: false, cached: true }), `${MAP_TREE_READ_EVIDENCE}c:1`);
  assert.equal(mapTreeReadEvidenceOf({ ms: null, ok: false, timeout: false, cached: false }), `${MAP_TREE_READ_EVIDENCE}0:0`);
  assert.deepEqual(mapTreeReadOf(`${MAP_TREE_READ_EVIDENCE}312:1`), { mtt: "312|1", timeout: false });
  assert.deepEqual(mapTreeReadOf(`${MAP_TREE_READ_EVIDENCE}1500:0:t`), { mtt: "1500|0", timeout: true });
  assert.deepEqual(mapTreeReadOf(`${MAP_TREE_READ_EVIDENCE}c:1`), { mtt: "c|1", timeout: false });
  assert.equal(mapTreeReadOf(`${MAP_TREE_READ_EVIDENCE}x:1`), null);
  assert.equal(MAP_TREE_EVIDENCE.startsWith("地図の木:"), false, "古い木（SCENE_TREE_LINE）の根拠の頭と別");
  assert.equal(`${MAP_TREE_READ_EVIDENCE}c:1`.startsWith(MAP_TREE_EVIDENCE), false, "読みの根拠は1行の根拠に当たらない");
  // スイッチ（既定 off・段で読む）
  assert.equal(MAP_TREE_SWITCH, "MAP_TREE_LINE");
  assert.equal(mapTreeLineOn({}), false);
  assert.equal(mapTreeLineOn({ MAP_TREE_LINE: "on" }), true);
  assert.equal(mapTreeLineOn({ MAP_TREE_LINE: "off" }), false);
}

// このファイルは staged-global と map-tree-key だけを読む（route-map-extras・station-expect・apply-route-map を読むと輪になる・画面からも読める）
{
  const src = readFileSync(join(__dirname, "..", "map-tree-read.ts"), "utf8");
  const imports = [...src.matchAll(/^import[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ["./staged-global", "./map-tree-key"]);
}
console.log("map-tree-read: ok");
