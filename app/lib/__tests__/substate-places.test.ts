// 2026-12-30 作業員W2（台帳 #2081 ■3 の決め ②・#2090）: 状態の置き場の正本 app/lib/substate-places.ts の試験
//   見るのは構造: 読み手の表が正本の列と同じか（並びも）・本番の判断書の「合う」の答えが全通りで変わらないか・自己点検 (a)〜(c) が悪い表を止めるか・
//   手書きの表が route-record に戻っていないか・正本のファイルが実行時の import を持たないか
// 実行: npx tsx app/lib/__tests__/substate-places.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SUBSTATE_PLACES, SUBSTATE_MATCH_ALSO_AT, SUBSTATE_MATERIAL_ALSO_AT, SUBSTATE_PLACEABLE_ALSO_AT, substateAlsoAtOf, substateLeafPlacesOf,
  substatePlacesCheckOf, substatePlacesRedOf, substatePlacesLineOf, substatePlacesSummaryOf, type SubstatePlaceRow, type SubstatePlacesCheckIn,
} from "../substate-places";
import { SUBSTATE_ALSO_AT as RR_ALSO, substateAtMatch } from "../route-record";
import { SUBSTATES, SUBSTATE_TABLE_ONLY, SUBSTATE_ALSO_AT as MAT_ALSO } from "../apply-route-substate";
import { STRATEGY_LEAVES, STRATEGY_SUBSTATE_LEAF } from "../strategy-table";
import { ROUTE_NODES, ROUTE_BRANCHES } from "../apply-route-map";

let n = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { n++; assert.ok(cond, `${name}${info === undefined ? "" : ` ${JSON.stringify(info)}`}`); };
type Tbl = Readonly<Record<string, readonly string[]>>;

// 12/30 まで route-record.ts に手で書いていた表（17 か所）。正本の match の列はこれと1字も同じ・並びも同じ
const OLD_RR: Tbl = {
  hearing_many_conditions: ["inquiry", "pickup"],
  proposing_considering: ["proposing", "interested", "estimate"],
  proposing_liked_one: ["proposing"],
  proposing_mismatch: ["proposing", "pickup"],
  brought_vacancy: ["pickup", "proposing"],
  viewing_dates: ["viewing_scheduled"],
  proposing_detail_question: ["estimate", "interested"],
  cost_over_budget: ["proposing", "interested"],
  cost_installment: ["proposing", "interested"],
};
// 材料の候補の手書きの表（apply-route-substate・凍結の間は手書きのまま）の 12/30 の中身
const OLD_MAT: Tbl = { apply_screening_worry: ["hearing", "inquiry", "interested"], proposing_considering: ["proposing"], proposing_liked_one: ["proposing", "pickup"] };
const norm = (t: Tbl) => JSON.stringify(Object.keys(t).sort().map((k) => [k, t[k]]));

// ── 読み手の表 = 正本の列 ──
ok("route-record の表は正本の match の列そのもの（同じ物を読む）", RR_ALSO === SUBSTATE_MATCH_ALSO_AT);
ok("match の列は今までの手書きの表と1字も同じ（状態の並びも置き場の並びも）", JSON.stringify(SUBSTATE_MATCH_ALSO_AT) === JSON.stringify(OLD_RR), SUBSTATE_MATCH_ALSO_AT);
ok("material の列は材料の手書きの表と同じ（置き場の並びも）", norm(SUBSTATE_MATERIAL_ALSO_AT) === norm(MAT_ALSO), { canon: SUBSTATE_MATERIAL_ALSO_AT, table: MAT_ALSO });
ok("材料の手書きの表は 12/30 の中身のまま（凍結）", norm(MAT_ALSO) === norm(OLD_MAT), MAT_ALSO);
ok("行 21・合う 17・材料 6・両方 2", SUBSTATE_PLACES.length === 21 && SUBSTATE_PLACES.filter((r) => r.match).length === 17 && SUBSTATE_PLACES.filter((r) => r.material).length === 6 && SUBSTATE_PLACES.filter((r) => r.match && r.material).length === 2);
{
  const pairs = (t: Tbl) => new Set(Object.entries(t).flatMap(([id, xs]) => xs.map((x) => `${id}@${x}`)));
  const u = pairs(SUBSTATE_PLACEABLE_ALSO_AT), m = pairs(SUBSTATE_MATCH_ALSO_AT), t = pairs(SUBSTATE_MATERIAL_ALSO_AT);
  ok("置ける場所（either）は合うと材料の和（21 か所・重なりは1つ）", u.size === 21 && [...m, ...t].every((x) => u.has(x)) && [...u].every((x) => m.has(x) || t.has(x)), [...u]);
}
ok("どの行にも訳がある・竹内さんの番の数は数か null（推測で埋めない）", SUBSTATE_PLACES.every((r) => r.why.trim().length > 0 && (r.n === null || (Number.isInteger(r.n) && r.n > 0))));
ok("材料の行の数は #804 の数え（審査の不安 7・2・2／検討します 3／1件に好意 2・2）", SUBSTATE_PLACES.filter((r) => r.material).map((r) => `${r.id}@${r.place}=${r.n}`).sort().join(",") ===
  ["apply_screening_worry@hearing=7", "apply_screening_worry@inquiry=2", "apply_screening_worry@interested=2", "proposing_considering@proposing=3", "proposing_liked_one@pickup=2", "proposing_liked_one@proposing=2"].join(","));
ok("表は凍っている（行も表も書き換えられない）", Object.isFrozen(SUBSTATE_PLACES) && SUBSTATE_PLACES.every((r) => Object.isFrozen(r)) && Object.isFrozen(SUBSTATE_MATCH_ALSO_AT) && Object.values(SUBSTATE_MATCH_ALSO_AT).every((x) => Object.isFrozen(x)));

// ── 本番の判断書の「合う」の答えが変わらない（全部の状態 × 駅 × 分かれ道 × 段 off/on を、今までの手書きの表の答えと比べる） ──
{
  const nodes: (string | null)[] = [null, ...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)];
  const branches: (string | null)[] = [null, ...Object.keys(ROUTE_BRANCHES)];
  let same = 0;
  const diff: string[] = [];
  for (const s of SUBSTATES) for (const node of nodes) for (const branch of branches) for (const env of [{}, { ROUTE_SUBSTATE_ALSO_AT: "on" }] as Record<string, string>[]) {
    const old = s.at === node || s.at === branch || (env.ROUTE_SUBSTATE_ALSO_AT === "on" && !!node && (OLD_RR[s.id] ?? []).includes(node));
    if (substateAtMatch(s, node, branch, env) === old) same++; else diff.push(`${s.id}|${node}|${branch}|${env.ROUTE_SUBSTATE_ALSO_AT ?? "off"}`);
  }
  ok(`判断書の合うの答えは全通りで今までと同じ（${same} 通り・違い 0）`, diff.length === 0 && same === SUBSTATES.length * nodes.length * branches.length * 2, diff.slice(0, 5));
}

// ── 自己点検 (a)〜(c)：本物の表 ──
const MAP_PLACES = new Set([...Object.keys(ROUTE_NODES), ...Object.keys(ROUTE_BRANCHES)]);
const REAL: SubstatePlacesCheckIn = { substates: SUBSTATES, tableOnly: SUBSTATE_TABLE_ONLY, matchTable: RR_ALSO, materialTable: MAT_ALSO, leafTable: STRATEGY_SUBSTATE_LEAF, leaves: STRATEGY_LEAVES, mapPlaces: MAP_PLACES };
const c = substatePlacesCheckOf(REAL);
ok("(a) 読み手の表と正本の列の差 0（合う・材料）", c.matchDiff.length === 0 && c.materialDiff.length === 0, { m: c.matchDiff, t: c.materialDiff });
ok("(b) 合うの置き場で葉に無い所は 0（③ 12/30 に 4→0・葉の表の側で足した）", c.matchNotInLeaves.length === 0, c.matchNotInLeaves);
ok("(c) 葉の行が無い・家が葉に無い・葉の id が無い・どの表にも無い id・表の形の誤りは 0", c.noLeafEntry.length + c.homeNotInLeaves.length + c.missingLeafIds.length + c.danglingIds.length + c.badRows.length === 0, c);
ok("本物の表は赤でない（(a)(b)(c) どれも 0）", !substatePlacesRedOf(c));
ok("数: 行 21・合う 17・材料 6", c.rows === 21 && c.match === 17 && c.material === 6);
{
  const lp = substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES);
  ok("葉の入る所は葉の駅と分かれ道の和（全部の状態に行）", SUBSTATES.every((s) => (lp.get(s.id)?.size ?? 0) > 0) && lp.get("proposing_considering")!.has("considering") && lp.get("viewing_dates")!.has("viewing_arrange"));
  ok("葉の表に無い葉の id は飛ばす（落とさない）", substateLeafPlacesOf({ x: ["no_such_leaf"] }, STRATEGY_LEAVES).get("x")!.size === 0);
}

// ── 自己点検：悪い表を止める ──
const base: SubstatePlaceRow[] = [...SUBSTATE_PLACES];
const row = (id: string, place: string, match = true, material = false): SubstatePlaceRow => ({ id, place, match, material, n: null, why: "試験" });
/** 正本の行を替え、読み手の表もその行から作る（(a) の差を出さずに形だけを見る） */
const withRows = (rows: readonly SubstatePlaceRow[]) => substatePlacesCheckOf({ ...REAL, rows, matchTable: substateAlsoAtOf("match", rows), materialTable: substateAlsoAtOf("material", rows) });
{
  const c1 = substatePlacesCheckOf({ ...REAL, matchTable: { ...RR_ALSO, viewing_dates: ["viewing_scheduled", "viewed"] } });
  ok("(a) 合うの表に正本に無い置き場 → 表だけ・赤", c1.matchDiff.includes("viewing_dates@viewed（表だけ）") && substatePlacesRedOf(c1), c1.matchDiff);
  const c2 = substatePlacesCheckOf({ ...REAL, matchTable: Object.fromEntries(Object.entries(RR_ALSO).filter(([k]) => k !== "viewing_dates")) });
  ok("(a) 合うの表から置き場が消える → 正本だけ・赤", c2.matchDiff.includes("viewing_dates@viewing_scheduled（正本だけ）") && substatePlacesRedOf(c2), c2.matchDiff);
  const c3 = substatePlacesCheckOf({ ...REAL, materialTable: { ...MAT_ALSO, proposing_liked_one: ["proposing"] } });
  ok("(a) 材料の表がずれる → 材料の差・赤", c3.materialDiff.includes("proposing_liked_one@pickup（正本だけ）") && c3.matchDiff.length === 0 && substatePlacesRedOf(c3), c3.materialDiff);
  const c4 = substatePlacesCheckOf({ ...REAL, materialTable: { ...MAT_ALSO, proposing_liked_one: ["proposing", "pickup", "pickup"] } });
  ok("(a) 表に同じ置き場が2つ → 表に2つ", c4.materialDiff.includes("proposing_liked_one@pickup（表に2つ）"), c4.materialDiff);
  ok("(a) 同じ名の2つの表を取り違えると差が出る（合うの表に材料の表を渡す）", substatePlacesCheckOf({ ...REAL, matchTable: MAT_ALSO }).matchDiff.length > 0);
}
{
  const vdHome = SUBSTATES.find((s) => s.id === "viewing_dates")!.at as string;
  const has = (cc: ReturnType<typeof withRows>, w: string) => cc.badRows.some((x) => x.includes(w)) && substatePlacesRedOf(cc);
  ok("(c) 家と同じ置き場の行", has(withRows([...base, row("viewing_dates", vdHome)]), "家と同じ置き場"));
  ok("(c) 同じ行が2つ", has(withRows([...base, base[0]]), "同じ行が2つ"));
  ok("(c) 地図に無い置き場", has(withRows([...base, row("viewing_dates", "no_such_place")]), "地図に無い置き場"));
  ok("(c) どの読み手の列も無い行", has(withRows([...base, row("viewing_dates", "viewed", false, false)]), "どの読み手の列も無い"));
  const tOnly = [...SUBSTATE_TABLE_ONLY][0];
  ok("(c) 表の札だけの状態に材料の列", has(withRows([...base, row(tOnly, "viewed", false, true)]), "表の札だけの状態に材料の列"));
  const d1 = withRows([...base, row("no_such_sub", "viewed")]);
  ok("(c) 正本にどの状態にも無い id", d1.danglingIds.includes("正本:no_such_sub") && substatePlacesRedOf(d1), d1.danglingIds);
  ok("(c) 合うの表・材料の表・葉の表の id も見る",
    substatePlacesCheckOf({ ...REAL, matchTable: { ...RR_ALSO, ghost: ["viewed"] } }).danglingIds.includes("合う:ghost") &&
    substatePlacesCheckOf({ ...REAL, materialTable: { ...MAT_ALSO, ghost: ["viewed"] } }).danglingIds.includes("材料:ghost") &&
    substatePlacesCheckOf({ ...REAL, leafTable: { ...STRATEGY_SUBSTATE_LEAF, ghost: ["va_slots"] } }).danglingIds.includes("葉:ghost"));
  const l1 = substatePlacesCheckOf({ ...REAL, leafTable: { ...STRATEGY_SUBSTATE_LEAF, viewing_dates: ["va_slots", "no_such_leaf"] } });
  ok("(c) 葉の id が無い", l1.missingLeafIds.includes("viewing_dates→no_such_leaf") && substatePlacesRedOf(l1), l1.missingLeafIds);
  const l2 = substatePlacesCheckOf({ ...REAL, leafTable: Object.fromEntries(Object.entries(STRATEGY_SUBSTATE_LEAF).filter(([k]) => k !== "viewing_dates")) });
  ok("(c) 葉の行が無い状態（その状態の (b) は数えない）", l2.noLeafEntry.includes("viewing_dates") && !l2.matchNotInLeaves.some((x) => x.startsWith("viewing_dates@")) && substatePlacesRedOf(l2), l2);
  const vdLeaf = substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES).get("viewing_dates")!;
  const away = Object.keys(ROUTE_NODES).find((x) => !vdLeaf.has(x) && x !== "viewing_scheduled")!;
  const l3 = substatePlacesCheckOf({ ...REAL, substates: SUBSTATES.map((s) => (s.id === "viewing_dates" ? { ...s, at: away } : s)) });
  ok("(c) 家が葉に入らない状態", !!away && l3.homeNotInLeaves.includes("viewing_dates") && substatePlacesRedOf(l3), { away, h: l3.homeNotInLeaves });
}
{
  // (b) 葉に無い合うの置き場を足すと数が増える・赤（③ 12/30 の後は 0 を保つ）
  const ctLeaf = substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES).get("cost_too_cheap")!;
  const ctHome = SUBSTATES.find((s) => s.id === "cost_too_cheap")!.at as string;
  const x = Object.keys(ROUTE_NODES).find((p) => !ctLeaf.has(p) && p !== ctHome)!;
  const b1 = withRows([...base, row("cost_too_cheap", x)]);
  ok("(b) 葉に無い合うの置き場を足す → 数が増える・赤", !!x && b1.matchNotInLeaves.includes(`cost_too_cheap@${x}`) && b1.matchNotInLeaves.length === c.matchNotInLeaves.length + 1 && substatePlacesRedOf(b1), { x, b: b1.matchNotInLeaves });
  const inLeaf = [...ctLeaf].find((p) => p !== ctHome && MAP_PLACES.has(p))!;
  const b2 = withRows([...base, row("cost_too_cheap", inLeaf)]);
  ok("(b) 葉に入る置き場なら数は増えない", !!inLeaf && b2.matchNotInLeaves.length === c.matchNotInLeaves.length, { inLeaf, b: b2.matchNotInLeaves });
  const b3 = withRows([...base, row("cost_too_cheap", x, false, true)]);
  ok("(b) 材料だけの行は (b) に数えない", b3.matchNotInLeaves.length === c.matchNotInLeaves.length);
}

// ── ③（12/30・統括役 OK）: 葉に無い合うの置き場 4→0 は葉の表の側で4つ足した。変異＝どれか1つを戻すと、その置き場だけが (b) に出て赤 ──
{
  const LEAF = STRATEGY_SUBSTATE_LEAF as Readonly<Record<string, readonly string[]>>;
  const vaSlots = STRATEGY_LEAVES.find((l) => l.id === "va_slots")!;
  ok("③ 足した4つ（brought_vacancy に cr_result・cost_over_budget に ec_cost・cost_installment に aw_answer・va_slots の駅に viewing_scheduled）",
    LEAF.brought_vacancy.includes("cr_result") && LEAF.cost_over_budget.includes("ec_cost") && LEAF.cost_installment.includes("aw_answer") && vaSlots.stations.includes("viewing_scheduled"),
    { bv: LEAF.brought_vacancy, cob: LEAF.cost_over_budget, ci: LEAF.cost_installment, va: vaSlots.stations });
  ok("③ 前からの葉と駅は残す（家の葉が先頭・va_slots の前の駅3つはそのまま）",
    LEAF.brought_vacancy[0] === "cr_promise" && LEAF.cost_over_budget[0] === "ec_answer" && LEAF.cost_installment[0] === "ec_answer" && vaSlots.stations.slice(0, 3).join() === "viewing_arrange,interested,apply_prep");
  const back = (leafTable: Readonly<Record<string, readonly string[]>>, leaves: typeof STRATEGY_LEAVES) => substatePlacesCheckOf({ ...REAL, leafTable, leaves });
  const without = (id: string, x: string): Readonly<Record<string, readonly string[]>> => ({ ...LEAF, [id]: LEAF[id].filter((y) => y !== x) });
  const noSched = STRATEGY_LEAVES.map((l) => (l.id === "va_slots" ? { ...l, stations: l.stations.filter((s) => s !== "viewing_scheduled") } : l));
  const cases: Array<[string, ReturnType<typeof substatePlacesCheckOf>, string]> = [
    ["brought_vacancy から cr_result を戻す", back(without("brought_vacancy", "cr_result"), STRATEGY_LEAVES), "brought_vacancy@pickup"],
    ["cost_over_budget から ec_cost を戻す", back(without("cost_over_budget", "ec_cost"), STRATEGY_LEAVES), "cost_over_budget@proposing"],
    ["cost_installment から aw_answer を戻す", back(without("cost_installment", "aw_answer"), STRATEGY_LEAVES), "cost_installment@proposing"],
    ["va_slots の駅から viewing_scheduled を戻す", back(LEAF, noSched), "viewing_dates@viewing_scheduled"],
  ];
  for (const [name, cc, at] of cases) ok(`③ 変異: ${name} → (b) はその置き場だけ・赤`, JSON.stringify(cc.matchNotInLeaves) === JSON.stringify([at]) && substatePlacesRedOf(cc), cc.matchNotInLeaves);
  // 材料だけの置き場の2つは今回は足さない（統括役 12/30 7時台「決め 12/02 で選ぶ所＝別の行」）。足す時はこの試験も直す
  const lp = substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES).get("apply_screening_worry")!;
  ok("③ 材料だけの置き場 apply_screening_worry@hearing・@inquiry は葉に足していない（別の行）", !lp.has("hearing") && !lp.has("inquiry"), [...lp]);
}
{
  // 列から表を作る関数の形
  const t = substateAlsoAtOf("match", [row("a", "p1"), row("a", "p2"), row("a", "p1"), row("b", "p3", false, true)]);
  ok("列から作る表: 並びは行の並び・同じ置き場は1つ・列の外の行は入らない", JSON.stringify(t) === JSON.stringify({ a: ["p1", "p2"] }), t);
  ok("either は両方の列", JSON.stringify(substateAlsoAtOf("either", [row("a", "p1"), row("b", "p3", false, true)])) === JSON.stringify({ a: ["p1"], b: ["p3"] }));
  ok("空の行は空の表", Object.keys(substateAlsoAtOf("match", [])).length === 0);
}

// ── 1行と detail の形（数と id だけ） ──
{
  const line = substatePlacesLineOf(c);
  ok("1行に数（行 21・合う 17・材料 6・差 0・葉に無い 0）", line.includes("行 21（合う 17・材料 6）") && line.includes("表と正本の差 合う 0・材料 0") && line.includes("合うの置き場で葉に無い 0・") && !line.startsWith("🔴"), line);
  ok("赤の時は 🔴 から", substatePlacesLineOf(substatePlacesCheckOf({ ...REAL, matchTable: MAT_ALSO })).startsWith("🔴"));
  ok("1行に会話 id・本文が無い（id と数だけ）", !/[0-9a-f]{8}-[0-9a-f]{4}/.test(line) && line.length < 800, line.length);
  const many = withRows([...base, ...["a1", "a2", "a3", "a4", "a5", "a6", "a7"].map((id) => row(id, "viewed"))]);
  const ml = substatePlacesLineOf(many);
  ok("長い一覧は6つまで・ほかの数（正本 7＋合うの表 7＝14 → 6 と ほか 8）", many.danglingIds.length === 14 && ml.includes("どの表にも無い id 14（") && ml.includes("・ほか 8）"), ml);
  const sm = substatePlacesSummaryOf(c);
  ok("detail の形（数・赤・葉に無い所の id）", sm.rows === 21 && sm.match === 17 && sm.material === 6 && sm.red === false && sm.match_diff === 0 && sm.material_diff === 0 && sm.match_not_in_leaves === 0 &&
    Array.isArray(sm.match_not_in_leaves_at) && (sm.match_not_in_leaves_at as string[]).length === 0 && sm.no_leaf_entry === 0 && sm.home_not_in_leaves === 0 && sm.missing_leaf_ids === 0 && sm.dangling_ids === 0 && sm.bad_rows === 0, sm);
}

// ── 入れ物の約束（手書きの表が戻らない・正本は実行時の import を持たない・朝の数えは正本を読む） ──
{
  const rr = readFileSync(join(__dirname, "..", "route-record.ts"), "utf8").replace(/\r\n/g, "\n");
  const sp = readFileSync(join(__dirname, "..", "substate-places.ts"), "utf8").replace(/\r\n/g, "\n");
  const dsr = readFileSync(join(__dirname, "..", "..", "..", "scripts", "lib", "digest-substate-rate.ts"), "utf8").replace(/\r\n/g, "\n");
  ok("route-record の表は正本から作る1行（手書きの表が戻っていない）",
    rr.includes("export const SUBSTATE_ALSO_AT: Readonly<Record<string, readonly string[]>> = SUBSTATE_MATCH_ALSO_AT;") && !/^\s+hearing_many_conditions:\s*\[/m.test(rr) && rr.includes('import { SUBSTATE_MATCH_ALSO_AT } from "./substate-places";'));
  ok("正本のファイルは実行時の import を持たない（route-record が本番で読む・循環を作らない）", !/^import\s+(?!type\s)/m.test(sp));
  ok("朝の数えの隣の駅は正本の match の列", /import \{ SUBSTATE_MATCH_ALSO_AT as ROUTE_SUBSTATE_ALSO_AT,[^;]*\} from "\.\.\/\.\.\/app\/lib\/substate-places";/.test(dsr));
  // 自己点検: 上の約束の調べ方が悪い形を止めるか（写しで確かめる）
  const badRr = rr.replace("= SUBSTATE_MATCH_ALSO_AT;", "= {\n  hearing_many_conditions: [\"inquiry\", \"pickup\"],\n};");
  ok("自己点検: 手書きの表に戻した写しは止まる", !(badRr.includes("= SUBSTATE_MATCH_ALSO_AT;") && !/^\s+hearing_many_conditions:\s*\[/m.test(badRr)));
  ok("自己点検: 実行時の import を足した写しは止まる", /^import\s+(?!type\s)/m.test(`import { SUBSTATES } from "./apply-route-substate";\n${sp}`) && !/^import\s+(?!type\s)/m.test(`import type { Substate } from "./apply-route-substate";\n${sp}`));
}

console.log(`substate-places ok ${n}`);
