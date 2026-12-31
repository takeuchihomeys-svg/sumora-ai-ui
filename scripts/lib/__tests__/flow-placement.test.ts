// scripts/lib/__tests__/flow-placement.test.ts — 台帳のスイッチを流れの手に置く表（台帳 #2066・253a706b）
//   実行: npx tsx scripts/lib/__tests__/flow-placement.test.ts
import assert from "node:assert/strict";
import { DOWNSTREAM_ORDER, FLOW_PLACEMENT, formatPlacementMd, placementProblems, placementTallyOf, type PlaceId } from "../flow-placement";
import { ENTRY_ORDER, LINKAGE_MAP } from "../../../app/lib/linkage-map";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; void name; };
const stepIds = ENTRY_ORDER.map((s) => s.id);
const mapSwitches = new Set<string>(LINKAGE_MAP.flatMap((r) => [...r.switches, ...r.readerSwitches]));

t("本物の表: 知らない手が無い・連携の地図の行と二重に置かない（正本は1つ）・名前の形", () => {
  assert.deepEqual(placementProblems(FLOW_PLACEMENT, { stepIds, mapSwitches }), []);
});

t("本物の表: 新しい順の入口の手（⓪〜⑦・一手）のうち、置いた物が無いのは ⑦ 書き戻しだけ（作った部品が無い＝作る物）", () => {
  const used = new Set(Object.values(FLOW_PLACEMENT));
  assert.deepEqual(stepIds.filter((id) => !used.has(id)), ["aixmeta_writeback"]);
  for (const d of DOWNSTREAM_ORDER) assert.ok(used.has(d), `下流 ${d} が空`);
});

t("本物の表: 指標の手（③ 地図・④ 木・⑤ ゴール）に竹内さんの 12/28〜29 の地図の部品が置かれている", () => {
  assert.equal(FLOW_PLACEMENT.STATION_EXPECT_LINE, "map_pos");
  assert.equal(FLOW_PLACEMENT.MAP_TREE_LINE, "tree");
  assert.equal(FLOW_PLACEMENT.MAP_TREE_ROUTES_LINE, "tree");
  assert.equal(FLOW_PLACEMENT.APPLY_ROUTE_BACKPLAN, "goal");
  // 2026-12-30 作業員W2（#2108・統括役の決め 12/30 8時台「道ごとに行を分ける」）: 近い番の鍵（NEAR_MAP_KEY）と状態の事実の1行（SUBSTATE_FACT_LINE）は連携の地図の行（read.substate_near・read.substate_fact）が正本＝表に書かない（前の置き場 ⓪・③ は表のコメントに残した）
  assert.equal(FLOW_PLACEMENT.NEAR_MAP_KEY, undefined, "近い番の鍵は連携の地図の行（read.substate_near）が正本＝表に書かない");
  assert.equal(FLOW_PLACEMENT.SUBSTATE_FACT_LINE, undefined, "状態の事実の1行は連携の地図の行（read.substate_fact）が正本＝表に書かない");
  assert.ok(LINKAGE_MAP.some((r) => r.id === "read.substate_near" && r.switches.includes("NEAR_MAP_KEY")) && LINKAGE_MAP.some((r) => r.id === "read.substate_fact" && r.switches.includes("SUBSTATE_FACT_LINE")), "移した先の地図の行がある");
  assert.equal(FLOW_PLACEMENT.TURN_READ, undefined, "一通の読みは連携の地図の行（read.turn_read）が正本＝表に書かない");
});

const L = (id: number, sw: string, stage = "built_off") => ({ id, stage, owner: "統括役", switch_name: sw });
const table: Record<string, PlaceId> = { A_LINE: "brain_read", B_LINE: "brain_read", C_LINE: "writer" };

t("分け方: 地図の行は onMap だけ・表の物は手へ（新しい行から）・どちらにも無い物は置けない物・空の名は数えない", () => {
  const r = placementTallyOf([L(10, "A_LINE"), L(30, "B_LINE"), L(20, "C_LINE"), L(40, "ON_MAP"), L(50, "NEW_ONE"), L(60, " ")], { table, mapSwitches: new Set(["ON_MAP"]) });
  assert.deepEqual(r.byPlace.brain_read.map((x) => x.id), [30, 10]);
  assert.deepEqual(r.byPlace.writer.map((x) => x.sw), ["C_LINE"]);
  assert.equal(r.onMap, 1);
  assert.deepEqual(r.unplaced.map((x) => x.sw), ["NEW_ONE"]);
});

t("人が読む形: 入口の手は配列の順（⓪→①→②→③…→一手→⑦）・その後に下流・置けない物の数", () => {
  const r = placementTallyOf([L(1, "A_LINE"), L(2, "C_LINE"), L(3, "NEW_ONE")], { table, mapSwitches: new Set() });
  const md = formatPlacementMd(r, ENTRY_ORDER.map((s) => ({ id: s.id, no: s.no, label: s.label })));
  const at = (s: string) => md.indexOf(s);
  const rows = ENTRY_ORDER.map((s) => at(`| ${s.no} ${s.label} |`));
  assert.ok(rows.every((x) => x > 0), "入口の手が全部出る");
  assert.deepEqual([...rows].sort((a, b) => a - b), rows, "配列の順");
  assert.ok(at("下流 返信の書き手") > rows[rows.length - 1], "下流は入口の後");
  assert.ok(md.includes("（作った物が無い）"), "空の手はそう書く（作る物）");
  assert.ok(md.includes("置けない物（表に無い）1本: #3 NEW_ONE"));
});

t("自己点検: 悪い表（知らない手・地図の行と二重・名前の形でない）を止める", () => {
  const bad = { X_LINE: "nowhere", ON_MAP: "writer", "bad-name": "writer" } as unknown as Record<string, PlaceId>;
  const p = placementProblems(bad, { stepIds, mapSwitches: new Set(["ON_MAP"]) });
  assert.ok(p.some((x) => x.startsWith("X_LINE: 知らない手")));
  assert.ok(p.some((x) => x.startsWith("ON_MAP: 連携の地図の行にもある")));
  assert.ok(p.some((x) => x.startsWith("bad-name: スイッチの名の形でない")));
});

console.log(`flow-placement: ${n} tests ok`);
