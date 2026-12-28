// npx tsx app/lib/__tests__/map-tree-key.test.ts
// 2026-12-28 作業員W1（台帳 #2004 ⑧）: 地図の木の鍵の正本（app/lib/map-tree-key.ts）の試験（作り物の値だけ・お客様の文は入れない）
//   構造を見る: 駅:場面 の鍵が #1966 の正本（W2 の shapeSceneKeyOf）と同じ字／読む側が「駅:場面」と「駅 > 場面」の両方を受け、深い鍵・駅でない頭を断る／
//   マスの引きは両方の書き方で同じマス（正本を先）／節の鍵の4段（場面なし・通なし・本人と確かめていない一手）／薄い節＝番と会話の両方／古さの線と流れの点検の判定
//   ／このファイルが何も import しない（apply-route-map → route-map-extras → station-expect → ここ、の輪を作らない）
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MAP_NODE_ID_RE, MAP_SCENE_SEP, MAP_SCENE_SEP_1964, MAP_TREE_MAX_AGE_HOURS, MAP_TREE_METRIC, MAP_TREE_NO_KIND, MAP_TREE_NO_SCENE, MAP_TREE_THIN_CONVS, MAP_TREE_THIN_N,
  MAP_TREE_BRANCHES, MAP_TREE_FOLLOWUP_SCENE, mapTreeBranchOf,
  MAP_TREE_BOTH, MAP_TREE_HIT_METRIC, MAP_TREE_JOIN, MAP_TREE_V, mapTreeActOf, mapTreeMoveOf,
  canonMapSceneKey, isMapNodeIn, mapSceneCellOf, mapSceneKeyOf, mapSceneOf, mapTreeBuiltAtOf, mapTreeFreshOf, mapTreeKeysOf, mapTreeSceneOf, mapTreeStaleVerdictOf, mapTreeThick, parseMapSceneKey,
} from "../map-tree-key";
import { ROUTE_NODES, MAIN_ROUTE } from "../apply-route-map";
import { shapeSceneKeyOf, shapeSceneOf } from "../../../scripts/lib/map-shape-compare";
import { MAP_THIN_N } from "../../../scripts/lib/map-dist";
import { STATION_EXPECT_THIN_N } from "../../../scripts/lib/station-expect-table";

// 何も import しない（輪を作らない・画面でも読める）
{
  const src = readFileSync(join(__dirname, "..", "map-tree-key.ts"), "utf8");
  assert.equal((src.match(/^\s*import\s/gm) ?? []).length, 0, "map-tree-key.ts は何も import しない");
  assert.ok(!/require\(/.test(src), "require もしない");
}

// 場面と駅:場面 の鍵: #1966 の正本（W2 の shapeSceneOf・shapeSceneKeyOf）と同じ字（W2 のファイルは触らない＝ここで突き合わせて止める）
{
  const scenes: unknown[] = ["cost", " cost ", "other", " other ", "", "  ", null, undefined, 3, "viewing", "property_share", "（場面なし）"];
  const nodes: Array<string | null | undefined> = ["pickup", " pickup ", "", null, undefined, "viewing_arrange", "分:x"];
  for (const s of scenes) assert.equal(mapSceneOf(s), shapeSceneOf(s), `場面 ${String(s)}`);
  for (const n of nodes) for (const s of scenes) {
    if (typeof s !== "string" && s !== null && s !== undefined) continue; // W2 の型は字か null
    assert.equal(mapSceneKeyOf(n, s), shapeSceneKeyOf(n, s as string | null | undefined), `鍵 ${String(n)} ${String(s)}`);
  }
  assert.equal(mapSceneKeyOf("pickup", "cost"), "pickup:cost");
  assert.equal(mapSceneKeyOf("pickup", "other"), null, "other は場面なし");
  assert.equal(mapSceneKeyOf("pickup", " "), null);
  assert.equal(mapSceneKeyOf(null, "cost"), null);
  assert.equal(MAP_SCENE_SEP, ":");
  assert.equal(MAP_SCENE_SEP_1964, " > ");
}

// 読む側: 両方の書き方を受ける・深い鍵・駅でない頭・空は断る
{
  for (const k of ["pickup:cost", "pickup > cost", " pickup:cost ", "pickup >  cost"]) {
    assert.deepEqual(parseMapSceneKey(k), { node: "pickup", scene: "cost" }, k);
    assert.equal(canonMapSceneKey(k), "pickup:cost", k);
  }
  assert.deepEqual(parseMapSceneKey("viewing_arrange > viewing", ROUTE_NODES), { node: "viewing_arrange", scene: "viewing" });
  for (const k of [
    "pickup", "pickup:", ":cost", "pickup:other", "pickup > other", // 場面なし・駅なし
    "pickup:cost > question", "pickup > cost > question", "pickup:cost:x", // 木の3段目より深い
    "分:cost", "分かれ:x > cost", "Pickup:cost", "1pickup:cost", // 駅でない頭
    "", 3, null, undefined,
  ]) assert.equal(parseMapSceneKey(k), null, `断る ${String(k)}`);
  // 駅の一覧を渡すと一覧で確かめる（形が駅でも一覧に無い頭は断る）
  assert.equal(parseMapSceneKey("nowhere:cost", ROUTE_NODES), null);
  assert.deepEqual(parseMapSceneKey("nowhere:cost"), { node: "nowhere", scene: "cost" }, "一覧なしは形だけ");
  // 地図の駅は全部、駅の id の形（一覧なしの確かめと一覧の確かめが食い違わない）
  for (const id of Object.keys(ROUTE_NODES)) assert.ok(MAP_NODE_ID_RE.test(id), id);
  for (const id of MAIN_ROUTE) assert.ok(isMapNodeIn(ROUTE_NODES, id), id);
  assert.equal(isMapNodeIn(ROUTE_NODES, "toString"), false, "持ち物の名は駅でない");
  assert.equal(isMapNodeIn(ROUTE_NODES, null), false);
}

// マスの引き: 表の鍵がどちらの書き方でも同じマス・両方あれば正本を先・場面なしは引かない
{
  const c1964 = { "pickup > cost": { n: 7 }, "pickup > viewing": { n: 2 } };
  const c1966 = { "pickup:cost": { n: 7 }, "pickup:viewing": { n: 2 } };
  assert.deepEqual(mapSceneCellOf(c1964, "pickup", "cost"), { key: "pickup > cost", cell: { n: 7 } });
  assert.deepEqual(mapSceneCellOf(c1966, "pickup", " cost "), { key: "pickup:cost", cell: { n: 7 } });
  assert.deepEqual(mapSceneCellOf({ ...c1964, "pickup:cost": { n: 9 } }, "pickup", "cost"), { key: "pickup:cost", cell: { n: 9 } }, "正本を先");
  assert.equal(mapSceneCellOf(c1966, "pickup", "other"), null);
  assert.equal(mapSceneCellOf(c1966, "pickup", "question"), null, "無いマス");
  assert.equal(mapSceneCellOf(undefined, "pickup", "cost"), null);
  assert.equal(mapSceneCellOf(Object.create({ "pickup:cost": { n: 1 } }) as Record<string, { n: number }>, "pickup", "cost"), null, "受け継いだ持ち物は引かない");
  assert.equal(mapSceneCellOf({} as Record<string, { n: number }>, "pickup", "constructor"), null, "持ち物の名を引かない");
}

// 節の鍵（4段）: 2段目の場面なし・3段目の通なし・4段目は本人と確かめた一手だけ・地図に無い駅は null
{
  const r = { station: "pickup", scene: "cost", ck: "question", act: "reply:answer", actOwn: true };
  assert.deepEqual(mapTreeKeysOf(r, ROUTE_NODES), ["pickup", "pickup:cost", "pickup:cost > question", "pickup:cost > question > reply:answer"]);
  assert.deepEqual(mapTreeKeysOf({ ...r, scene: "other", ck: null }, ROUTE_NODES), ["pickup", `pickup:${MAP_TREE_NO_SCENE}`, `pickup:${MAP_TREE_NO_SCENE} > ${MAP_TREE_NO_KIND}`, `pickup:${MAP_TREE_NO_SCENE} > ${MAP_TREE_NO_KIND} > reply:answer`]);
  assert.equal(mapTreeKeysOf({ ...r, actOwn: false }, ROUTE_NODES)![3], null, "本人と確かめていない一手は4段目に入れない");
  assert.equal(mapTreeKeysOf({ ...r, act: null }, ROUTE_NODES)![3], null);
  assert.equal(mapTreeKeysOf({ ...r, station: "nowhere" }, ROUTE_NODES), null);
  assert.equal(mapTreeKeysOf({ ...r, station: null }, ROUTE_NODES), null);
  // 2段目の鍵は駅:場面 の正本と同じ（場面のある番）
  assert.equal(mapTreeKeysOf(r, ROUTE_NODES)![1], shapeSceneKeyOf("pickup", "cost"));
  assert.equal(mapTreeSceneOf(" other "), MAP_TREE_NO_SCENE);
  assert.equal(mapTreeSceneOf("cost"), "cost");
}

// 薄い節: 番と会話の両方（線は W2 の MAP_THIN_N・#1964 の線と同じ 5）
{
  assert.equal(MAP_TREE_THIN_N, MAP_THIN_N, "番の線は W2 の MAP_THIN_N と同じ");
  assert.equal(MAP_TREE_THIN_N, STATION_EXPECT_THIN_N, "#1964 の線とも同じ");
  assert.equal(MAP_TREE_THIN_CONVS, 3);
  assert.equal(mapTreeThick(5, 3), true);
  assert.equal(mapTreeThick(4, 9), false, "番が足りない");
  assert.equal(mapTreeThick(50, 2), false, "1つか2つの会話だけ＝薄い");
  assert.equal(mapTreeThick(5, 2, 5, 2), true, "線は引数で変えられる");
}

// 古さ: 線の内だけ読む・今より先（12分を超える）・読めない時刻は読まない・流れの点検の判定
{
  const now = Date.parse("2026-12-29T00:00:00.000Z");
  assert.deepEqual(mapTreeFreshOf("2026-12-28T13:00:00.000Z", now), { fresh: true, hours: 11 });
  assert.deepEqual(mapTreeFreshOf(new Date(now - MAP_TREE_MAX_AGE_HOURS * 3_600_000).toISOString(), now), { fresh: true, hours: 36 });
  assert.equal(mapTreeFreshOf(new Date(now - (MAP_TREE_MAX_AGE_HOURS + 0.5) * 3_600_000).toISOString(), now).fresh, false);
  assert.equal(mapTreeFreshOf(new Date(now + 6 * 60_000).toISOString(), now).fresh, true, "時計のずれ 6分は読む");
  assert.equal(mapTreeFreshOf(new Date(now + 60 * 60_000).toISOString(), now).fresh, false, "1時間先は読まない");
  assert.deepEqual(mapTreeFreshOf("x", now), { fresh: false, hours: null });
  assert.deepEqual(mapTreeFreshOf(null, now), { fresh: false, hours: null });
  assert.equal(mapTreeBuiltAtOf({ built_at: "2026-12-28T13:00:00.000Z" }), "2026-12-28T13:00:00.000Z");
  for (const d of [null, [], "x", { built_at: "x" }, { built_at: 3 }, {}]) assert.equal(mapTreeBuiltAtOf(d), null);
  assert.equal(mapTreeStaleVerdictOf(null, now).red, true);
  assert.ok(mapTreeStaleVerdictOf(null, now).why.includes(MAP_TREE_METRIC));
  assert.equal(mapTreeStaleVerdictOf({ day: "2026-12-28", detail: {} }, now).red, true);
  assert.deepEqual(mapTreeStaleVerdictOf({ day: "2026-12-28", detail: { built_at: "2026-12-28T13:00:00.000Z" } }, now), { red: false, why: "地図の木は 11時間前に作った", hours: 11 });
  const old = mapTreeStaleVerdictOf({ day: "2026-12-26", detail: { built_at: "2026-12-26T13:00:00.000Z" } }, now);
  assert.equal(old.red, true);
  assert.equal(old.hours, 59);
}
// 2026-12-28 #2004 ⑦: 枝（本線＝お客様の通に答える番・追客＝お客様が黙った時）。追客の鍵も同じ mapTreeKeysOf で作り、2段目は「駅:（黙った時）」＝駅と場面に読める（取り違えない）
{
  assert.deepEqual(MAP_TREE_BRANCHES, ["reply", "followup"]);
  const ks = mapTreeKeysOf({ station: "proposing", scene: MAP_TREE_FOLLOWUP_SCENE, ck: "黙って3〜7日", act: "aix:property_recommendation", actOwn: true }, ROUTE_NODES)!;
  assert.deepEqual(ks, ["proposing", "proposing:（黙った時）", "proposing:（黙った時） > 黙って3〜7日", "proposing:（黙った時） > 黙って3〜7日 > aix:property_recommendation"]);
  assert.deepEqual(parseMapSceneKey(ks[1], ROUTE_NODES), { node: "proposing", scene: MAP_TREE_FOLLOWUP_SCENE }, "2段目は駅と場面に読める");
  assert.equal(mapTreeBranchOf({ depth: 2, scene: MAP_TREE_FOLLOWUP_SCENE }), "followup");
  assert.equal(mapTreeBranchOf({ depth: 4, scene: MAP_TREE_FOLLOWUP_SCENE }), "followup");
  assert.equal(mapTreeBranchOf({ depth: 1, scene: null }), "reply", "駅の根は本線");
  assert.equal(mapTreeBranchOf({ depth: 3, scene: MAP_TREE_NO_SCENE }), "reply");
  assert.equal(mapTreeBranchOf({ depth: 2, scene: "cost" }), "reply");
  assert.notEqual(MAP_TREE_FOLLOWUP_SCENE, MAP_TREE_NO_SCENE, "場面なしと別の字");
}
// 2026-12-28 #2012 ①: 4段目の札に返信＋AIX（both:<種類>）。表の act_kind both で記録の一手が aix の番だけ・ほかはそのまま・2回かけても同じ
{
  const k = { MAP_TREE_BOTH, MAP_TREE_HIT_METRIC, MAP_TREE_JOIN, MAP_TREE_V, mapTreeActOf, mapTreeMoveOf, mapTreeKeysOf };
  assert.equal(k.MAP_TREE_BOTH, "both:");
  assert.equal(k.MAP_TREE_V, "map-tree@2", "札の種類が変わったので版を上げた");
  assert.equal(k.MAP_TREE_HIT_METRIC, "route:map_tree_branch_hit");
  assert.equal(k.mapTreeActOf("aix:estimate_sheet", "both"), "both:estimate_sheet");
  assert.equal(k.mapTreeActOf("aix:estimate_sheet", "aix"), "aix:estimate_sheet");
  assert.equal(k.mapTreeActOf("reply:answer", "both"), "reply:answer", "記録に AIX が無い番は記録の一手のまま");
  assert.equal(k.mapTreeActOf("both:estimate_sheet", "both"), "both:estimate_sheet", "2回かけても同じ");
  assert.equal(k.mapTreeActOf(null, "both"), null);
  assert.deepEqual(["both:x", "aix:x", "reply:answer", "x", null].map((a) => k.mapTreeMoveOf(a)), ["both", "aix", "reply", null, null]);
  const keys = k.mapTreeKeysOf({ station: "pickup", scene: "cost", ck: "question", act: k.mapTreeActOf("aix:property_send", "both"), actOwn: true }, ROUTE_NODES);
  assert.equal(keys?.[3], `pickup:cost${k.MAP_TREE_JOIN}question${k.MAP_TREE_JOIN}both:property_send`);
}
console.log("map-tree-key: ok");
