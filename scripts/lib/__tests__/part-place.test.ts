// scripts/lib/__tests__/part-place.test.ts — ブレインの材料の部品を流れの手に置き、手ごとに4つを数える（台帳 #1770・#2066）
//   実行: npx tsx scripts/lib/__tests__/part-place.test.ts
import assert from "node:assert/strict";
import { PART_PLACEMENT, UNPLACED, partPlaceDetail, partPlaceLines, partPlaceOf, partPlacementProblems, partPlacesOf, partReachByPlace, placeOrder, switchesOfPartName } from "../part-place";
import { DOWNSTREAM_ORDER, FLOW_PLACEMENT, placementProblems } from "../flow-placement";
import { PART_ROWS, partReachSummary, type PartReachCount } from "../../../app/lib/part-reach";
import { ENTRY_ORDER, LINKAGE_MAP } from "../../../app/lib/linkage-map";

let n = 0;
const t = (name: string, fn: () => void) => { fn(); n++; void name; };

t("本物: 部品の表（PART_ROWS）の全部が手に置ける（置けない 0）", () => {
  const places = partPlacesOf(PART_ROWS);
  const un = [...places.values()].filter((p) => !p.place).map((p) => `${p.key}: ${p.why}`);
  assert.deepEqual(un, []);
  assert.equal(places.size, PART_ROWS.length);
});

t("本物: 部品の表 PART_PLACEMENT に、地図か置く表で手が決まる部品を書かない（正本は1つ）・知らない手と部品が無い", () => {
  assert.deepEqual(partPlacementProblems(PART_ROWS), []);
});

t("本物: 置く表に足した部品のスイッチも、連携の地図の行と二重に置かない", () => {
  const mapSwitches = new Set<string>(LINKAGE_MAP.flatMap((r) => [...r.switches, ...r.readerSwitches]));
  assert.deepEqual(placementProblems(FLOW_PLACEMENT, { stepIds: ENTRY_ORDER.map((s) => s.id), mapSwitches }), []);
});

t("本物: 手の決まり方の内訳（地図の行・置く表・部品の表）がそろい、部品の表は名前にスイッチ名の無い部品だけ", () => {
  const places = [...partPlacesOf(PART_ROWS).values()];
  const by = (h: string) => places.filter((p) => p.how === h).length;
  assert.equal(by("map") + by("table") + by("part"), PART_ROWS.length);
  for (const p of places.filter((x) => x.how === "part")) {
    const r = PART_ROWS.find((x) => x.key === p.key)!;
    assert.deepEqual(switchesOfPartName(r.name), [], `${p.key} は名前にスイッチ名があるのに部品の表で置いた`);
  }
});

t("名前のスイッチ名: 出た順・重なりなし・小文字や1語は拾わない", () => {
  assert.deepEqual(switchesOfPartName("了承（ACK_FORM_BRAIN・ACK_CONFIRM_AIX_PATH・ACK_FORM_BRAIN）"), ["ACK_FORM_BRAIN", "ACK_CONFIRM_AIX_PATH"]);
  assert.deepEqual(switchesOfPartName("入居が先の今から探す（#737）"), []);
  assert.deepEqual(switchesOfPartName("AIX の辞書 TPO"), []);
});

// ---- 自己点検（悪い入力を止める） ----
const steps = [{ id: "situation" as const, rows: ["r.on_step"] }, { id: "act" as const, rows: [] as string[] }];
const mapRows = [
  { id: "r.on_step", switches: ["SW_ON_STEP"], readerSwitches: [] },
  { id: "r.no_step", switches: ["SW_NO_STEP"], readerSwitches: [] },
  { id: "r.reader", switches: [], readerSwitches: ["SW_READER"] },
];
const table = { SW_TABLE: "goal" as const, SW_ON_STEP: "writer" as const };
const src = { steps, mapRows, table, partTable: { p_free: "act" as const, p_dup: "act" as const } };

t("順: 地図の行の手が置く表より先・置く表が部品の表より先", () => {
  assert.equal(partPlaceOf({ key: "a", name: "x（SW_ON_STEP）" }, src).place, "situation");
  assert.equal(partPlaceOf({ key: "a", name: "x（SW_ON_STEP）" }, src).how, "map");
  assert.equal(partPlaceOf({ key: "b", name: "x（SW_TABLE）" }, src).place, "goal");
  assert.equal(partPlaceOf({ key: "p_free", name: "名前だけ" }, src).how, "part");
  assert.equal(partPlaceOf({ key: "c", name: "x（SW_UNKNOWN・SW_TABLE）" }, src).place, "goal", "前のスイッチが無ければ次のスイッチで引く");
});

t("置けない部品は理由つき: 地図の行が手の rows に無い／どこにも無い／名前にスイッチ名が無い", () => {
  const a = partPlaceOf({ key: "d", name: "x（SW_NO_STEP）" }, src);
  assert.equal(a.place, null);
  assert.match(a.why, /r\.no_step がどの手の rows にも無い/);
  assert.match(partPlaceOf({ key: "e", name: "x（SW_UNKNOWN）" }, src).why, /地図にも置く表にも無い/);
  assert.match(partPlaceOf({ key: "f", name: "名前だけ" }, src).why, /名前にスイッチ名が無い/);
  // 読む側の親のスイッチだけの行も地図の行（手の rows に無ければ置けない）
  assert.match(partPlaceOf({ key: "g", name: "x（SW_READER）" }, src).why, /r\.reader/);
});

t("部品の表の点検が止める: 地図か置く表で決まる部品を二重に書いた・知らない部品・知らない手", () => {
  const rows = [{ key: "p_free", name: "名前だけ" }, { key: "p_dup", name: "x（SW_TABLE）" }];
  const p = partPlacementProblems(rows, { ...src, partTable: { p_free: "act", p_dup: "act", p_ghost: "act", p_bad: "nowhere" as never } });
  assert.ok(p.some((x) => x.startsWith("p_dup: 置く表 で手が決まる")), p.join(" / "));
  assert.ok(p.some((x) => x.startsWith("p_ghost: 部品の表（PART_ROWS）に無い")));
  assert.ok(p.some((x) => x.startsWith("p_bad: 知らない手")));
  assert.ok(!p.some((x) => x.startsWith("p_free")));
});

// ---- 手ごとの数 ----
const frac = (ok: number, of: number) => ({ ok, of });
const mk = (key: string, hold: number, usedOf: number, reflOf: number, deliveredOf = hold ? 1 : 0): PartReachCount => ({
  key, name: key, owner: "x", kind: "move", via: null, mech: false, hold,
  delivered: frac(deliveredOf, deliveredOf), used: frac(usedOf, usedOf), reflected: frac(reflOf, reflOf),
  lift: { closeOn: 0, judgedOn: 0, closeOff: 0, judgedOff: 0, pts: null, verdict: "—" }, pair: null, gaps: [],
});

t("手ごとの数: 部品と持つの和は全体と同じ・並びは入口の手の配列 → 下流 → 置けない（あれば最後）", () => {
  const cs = [mk("p1", 3, 2, 1), mk("p2", 0, 0, 0), mk("p3", 2, 0, 0), mk("p4", 1, 1, 0)];
  const places = new Map([
    ["p1", { key: "p1", place: "situation" as const, how: "map" as const, sw: "S", why: "" }],
    ["p2", { key: "p2", place: "situation" as const, how: "map" as const, sw: "S", why: "" }],
    ["p3", { key: "p3", place: "act" as const, how: "table" as const, sw: "T", why: "" }],
  ]);
  const by = partReachByPlace(cs, places);
  assert.equal(by.reduce((a, r) => a + r.summary.parts, 0), cs.length);
  assert.equal(by.reduce((a, r) => a + r.summary.held, 0), partReachSummary(cs).held);
  assert.deepEqual(by.map((r) => r.place), [...ENTRY_ORDER.map((s) => s.id), ...DOWNSTREAM_ORDER, UNPLACED]);
  const si = by.find((r) => r.place === "situation")!;
  assert.deepEqual([si.summary.parts, si.summary.held, si.deliveredCounted, si.summary.usedCounted, si.gapUsedKeys.length, si.liftOnlyKeys.length], [2, 1, 1, 1, 0, 0]);
  const ac = by.find((r) => r.place === "act")!;
  assert.deepEqual([ac.gapUsedKeys, ac.liftOnlyKeys], [["p3"], ["p3"]]);
  assert.deepEqual(by.find((r) => r.place === UNPLACED)!.keys, ["p4"]);
  const md = partPlaceLines(by, "試し", places).join("\n");
  assert.match(md, /置けない部品 1: p4/);
  assert.ok(md.includes("| ① 状況の読み（統括の入口） | 2 | 1 | 1 | 1 | 0 | 1 | 0 | 0／0 |"), md);
  const d = partPlaceDetail(by);
  assert.deepEqual(d.act.gapUsedKeys, ["p3"]);
  assert.equal(d[UNPLACED].parts, 1);
});

t("置けない部品が無い時は置けないの行を出さず、そう書く", () => {
  const cs = [mk("p1", 1, 1, 1)];
  const places = new Map([["p1", { key: "p1", place: "goal" as const, how: "table" as const, sw: "T", why: "" }]]);
  const by = partReachByPlace(cs, places);
  assert.ok(!by.some((r) => r.place === UNPLACED));
  assert.match(partPlaceLines(by, "試し").join("\n"), /置けない部品 0/);
  assert.equal(placeOrder().length, ENTRY_ORDER.length + DOWNSTREAM_ORDER.length + 1);
});

t("本物の部品の表: 手の値は入口の手か下流だけ", () => {
  const ok = new Set<string>([...ENTRY_ORDER.map((s) => s.id), ...DOWNSTREAM_ORDER]);
  for (const [k, p] of Object.entries(PART_PLACEMENT)) assert.ok(ok.has(p), `${k}: ${p}`);
});

console.log(`part-place: ${n} tests ok`);
