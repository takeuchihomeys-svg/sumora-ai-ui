// 2026-12-29 作業員W2（台帳 #2002 の土台・#2081 (a)）: 判断書 digest.ar の細かい状態が入る率（駅ごと・書き手ごと）の純関数の試験
// 実行: npx tsx scripts/lib/__tests__/digest-substate-rate.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  substateRateOf, substateRateLineOf, substateRateQualityRows, stationSubHomeOf, writerKindOf, DIGEST_SUB_SHAPE, WRITER_KINDS, DIGEST_SUBSTATE_VERSION,
  SUBSTATE_PLACES_CHECK_IN, DIGEST_SUBSTATE_PLACES_METRIC, DIGEST_SUBSTATE_HOME_MISS_METRIC, ROUTE_BRANCH_ORDER, ROUTE_BRANCH_LATE, type SubRateIn,
} from "../digest-substate-rate";
import { substatePlacesCheckOf, substatePlacesRedOf, substateLeafPlacesOf, substatePlacesSummaryOf } from "../../../app/lib/substate-places";
import { STRATEGY_LEAVES, STRATEGY_SUBSTATE_LEAF } from "../../../app/lib/strategy-table";
import { ROUTE_NODES, ROUTE_BRANCHES, resolveRouteBranch, type RouteBranchId, type ApplyRouteSignals } from "../../../app/lib/apply-route-map";
import { SUBSTATES, SUBSTATE_ALSO_AT as MATERIAL_ALSO_AT, SUBSTATE_TABLE_ONLY } from "../../../app/lib/apply-route-substate";
import { MAIN_ROUTE } from "../../../app/lib/apply-route-map";
import { MAP_NO_SUB_OK, MAP_SUB_TODO } from "../map-check";
import { substateAtMatch, SUBSTATE_ALSO_AT, SUBSTATE_ALSO_AT_ADD, SUBSTATE_ALLOW_DEFAULT, SUBSTATE_ALLOW_DEFAULT_V2 } from "../../../app/lib/route-record";
import { qualityDailyRowProblems } from "../quality-daily-scope";

let n = 0;
const ok = (name: string, cond: boolean, info?: unknown) => { n++; assert.ok(cond, `${name}${info === undefined ? "" : ` ${JSON.stringify(info)}`}`); };

// ── 書き手の種類 ──
ok("見張りにつながらない判断は unwatched（書き手の字があっても）", writerKindOf("takeuchi", false) === "unwatched");
ok("竹内さん", writerKindOf("takeuchi", true) === "takeuchi");
ok("ほかのスタッフは employee", writerKindOf("other_staff", true) === "employee" && writerKindOf(" staffB ", true) === "employee");
ok("見張りの番だが書き手が空・null は none", writerKindOf("", true) === "none" && writerKindOf(null, true) === "none" && writerKindOf("  ", true) === "none");

// ── 駅の置き場の種類（正本の表から・決め打ちしない） ──
const home = (id: string) => stationSubHomeOf(id);
for (const node of MAIN_ROUTE) {
  const at = SUBSTATES.filter((s) => s.at === node);
  const want = at.length ? (at.some((s) => !SUBSTATE_TABLE_ONLY.has(s.id)) ? "net" : "table_only") : node in MAP_NO_SUB_OK ? "no_sub_ok" : node in MAP_SUB_TODO ? "todo" : "none";
  ok(`駅 ${node} の置き場の種類は正本の表どおり`, home(node) === want, { got: home(node), want });
}
ok("本線のどの駅も置き場の種類が none でない（地図の形の点検と同じ）", MAIN_ROUTE.every((x) => home(x) !== "none"), MAIN_ROUTE.filter((x) => home(x) === "none"));
// 12/29 の表: 物件ピックアップ・問い合わせ・内覧予定は表の札だけ（網に無い）
for (const x of ["pickup", "inquiry", "viewing_scheduled"]) ok(`${x} は表の札だけ（今の表）`, home(x) === "table_only");
for (const x of ["proposing", "viewing_arrange", "estimate", "interested", "hearing", "apply_prep"]) ok(`${x} は網で出る置き場あり（今の表）`, home(x) === "net");
ok("申込中は無しでよい訳・内覧済みは作る行", home("applying") === "no_sub_ok" && home("viewed") === "todo");
ok("表に無い駅・キーの名前（constructor 等）は none", home("no_such_station") === "none" && home("constructor") === "none" && home("__proto__") === "none");
// 小さな表で: 表の札だけと網の状態が混ざる駅は net
const mini = { substates: [{ id: "a1", at: "A" }, { id: "a2", at: "A" }, { id: "b1", at: "B" }], tableOnly: new Set(["a1", "b1"]), noSubOk: { C: "訳" }, subTodo: { D: "行" } };
ok("混ざる駅は net・表の札だけの駅は table_only・訳・作る行・無し", stationSubHomeOf("A", mini) === "net" && stationSubHomeOf("B", mini) === "table_only" && stationSubHomeOf("C", mini) === "no_sub_ok" && stationSubHomeOf("D", mini) === "todo" && stationSubHomeOf("E", mini) === "none");

// ── 率の数え ──
// 正本の表から、駅と合う状態・合わない状態・隣の駅の状態を選ぶ（決め打ちの id にしない）
const netSub = SUBSTATES.find((s) => !SUBSTATE_TABLE_ONLY.has(s.id) && (MAIN_ROUTE as readonly string[]).includes(s.at))!;
const otherNode = MAIN_ROUTE.find((x) => x !== netSub.at && !(SUBSTATE_ALSO_AT[netSub.id] ?? []).includes(x) && !(x in MAP_NO_SUB_OK))!;
const alsoPair = Object.entries(SUBSTATE_ALSO_AT).filter(([id]) => id !== netSub.id).map(([id, xs]) => ({ id, node: xs.find((x) => (MAIN_ROUTE as readonly string[]).includes(x) && SUBSTATES.find((s) => s.id === id)?.at !== x) })).find((x) => !!x.node)!;
const branchSub = SUBSTATES.find((s) => !(MAIN_ROUTE as readonly string[]).includes(s.at))!;
ok("試験の材料が表から取れる", !!netSub && !!otherNode && !!alsoPair?.node && !!branchSub, { netSub: netSub?.id, otherNode, alsoPair, branchSub: branchSub?.id });
// 隣の駅の表は route-record の表（substateAtMatch が読む）＝材料の候補の表（apply-route-substate の同じ名の表）ではない
const onlyRoute = Object.entries(SUBSTATE_ALSO_AT).flatMap(([id, xs]) => xs.map((x) => ({ id, node: x })))
  .find((p) => (MAIN_ROUTE as readonly string[]).includes(p.node) && SUBSTATES.find((s) => s.id === p.id)?.at !== p.node && !(MATERIAL_ALSO_AT[p.id] ?? []).includes(p.node));
ok("route-record にだけある隣の駅がある（同じ名の表が2つある印）", !!onlyRoute, onlyRoute);
{
  const ro = substateRateOf([{ ar: `${onlyRoute!.node}||${onlyRoute!.id}|v1`, writer: "employee" }]);
  ok("隣の駅は route-record の表で数える（材料の候補の表で数えると 0 になる）", ro.total.alsoAt === 1 && ro.total.atMatch === 0, ro.total);
}

const rows: SubRateIn[] = [
  { ar: `${netSub.at}||${netSub.id}|v1`, writer: "employee" },          // 駅と合う
  { ar: `${otherNode}||${netSub.id}|v1`, writer: "employee" },          // 入るが駅と合わない
  { ar: `${otherNode}|||v1`, writer: "takeuchi" },                       // 入らない
  { ar: `${alsoPair.node}||${alsoPair.id}|v2`, writer: "none" },         // 隣の駅（合うには数えない）
  { ar: `${otherNode}|${branchSub.at}|${branchSub.id}|v1`, writer: "unwatched" }, // 分かれ道で合う
  { ar: `${netSub.at}||no_such_sub|v1`, writer: "employee" },           // 辞書に無い状態
  { ar: `-|${branchSub.at}|${branchSub.id}|v1`, writer: "employee" },   // 駅の無い分かれ道だけ（total には入る・駅ごとには入らない）
  { ar: null, writer: "employee" }, { ar: "", writer: "takeuchi" }, { ar: "-|-|x|v1", writer: "none" }, { ar: 123 as unknown as string, writer: "employee" }, // 読めない
];
const r = substateRateOf(rows);
ok("版", r.version === DIGEST_SUBSTATE_VERSION);
ok("読めない ar は noAr（4）で分母に入れない", r.noAr === 4 && r.total.n === 7, { noAr: r.noAr, n: r.total.n });
ok("駅の無い分かれ道だけは branchOnly（1）", r.branchOnly === 1);
ok("入る 6・合う 3（駅1＋分かれ道2）・隣 1・辞書に無い 1", r.total.withSub === 6 && r.total.atMatch === 3 && r.total.alsoAt === 1 && r.total.unknownSub === 1, r.total);
ok("割合は 1 桁の小数", r.total.subPct === 85.7 && r.total.atMatchPct === 42.9, r.total);
ok("書き手ごとの n の和＝total の n", WRITER_KINDS.reduce((a, k) => a + r.byWriter[k].n, 0) === r.total.n);
ok("従業員 4（合う 2＝駅と分かれ道だけ）・竹内さん 1・なし 1・見張りの外 1", r.byWriter.employee.n === 4 && r.byWriter.employee.atMatch === 2 && r.byWriter.takeuchi.n === 1 && r.byWriter.none.n === 1 && r.byWriter.unwatched.n === 1, r.byWriter);
ok("駅ごとの n の和＝total − 分かれ道だけ", Object.values(r.byStation).reduce((a, s) => a + s.n, 0) === r.total.n - r.branchOnly);
ok("駅ごとの書き手の n の和＝その駅の n", Object.values(r.byStation).every((s) => WRITER_KINDS.reduce((a, k) => a + s.byWriter[k].n, 0) === s.n));
ok("駅と合う駅の行に置き場の種類が付く", r.byStation[netSub.at]?.home === "net" && r.byStation[netSub.at]?.atMatch === 1);
ok("合わない状態は offStation に id で（隣・辞書に無い・合わない）", r.offStation[netSub.id] === 1 && r.offStation[alsoPair.id] === 1 && r.offStation["no_such_sub"] === 1 && !(branchSub.id in r.offStation), r.offStation);
ok("駅ごとは判断の多い順", (() => { const xs = Object.values(r.byStation).map((s) => s.n); return xs.every((v, i) => i === 0 || v <= xs[i - 1]); })());
ok("v1 の行（alsoOn の無い行）は隣の駅を合う側に数えない（alsoCounted 0）", r.total.alsoCounted === 0, r.total);
ok("地図の外の判断が無い日は outOfMap が 0", r.outOfMap.n === 0 && Object.keys(r.outOfMap.byNode).length === 0, r.outOfMap);

// ── v2 ①: 申込の後（地図の外＝MAP_NO_SUB_OK の駅）は分母から外して別に数える（統括役 12/29 23時台の決め ①・竹内さんの決め「申込以降は対象外」） ──
const outNodes = Object.keys(MAP_NO_SUB_OK);
ok("地図の外の駅は正本の表から（applying・won）", outNodes.includes("applying") && outNodes.includes("won"), outNodes);
{
  const oRows: SubRateIn[] = [
    ...rows,
    { ar: `applying|rank_waiting|${netSub.id}|v1`, writer: "unwatched" },  // 申込の後・札あり
    { ar: `applying|postponed||v1`, writer: "none" },                      // 申込の後・札なし
    { ar: `won|||v1`, writer: "employee" },                                // 成約・札なし
    { ar: `applying|${branchSub.at}|${branchSub.id}|v1`, writer: "unwatched" }, // 申込の後でも分かれ道の置き場は合う（数えるのは outOfMap の中だけ）
  ];
  const o = substateRateOf(oRows);
  ok("申込の後は total・書き手・駅ごとに入れない（v1 の 7 のまま）", o.total.n === r.total.n && o.total.withSub === r.total.withSub && o.total.atMatch === r.total.atMatch && WRITER_KINDS.every((k) => o.byWriter[k].n === r.byWriter[k].n), { o: o.total, r: r.total });
  ok("申込の後の駅は駅ごとの表に出ない", !("applying" in o.byStation) && !("won" in o.byStation), Object.keys(o.byStation));
  ok("申込の後の状態は offStation に入れない", JSON.stringify(o.offStation) === JSON.stringify(r.offStation), o.offStation);
  ok("outOfMap に 4（札あり 2・分かれ道で合う 1）・駅ごとの判断の数（applying 3・won 1）", o.outOfMap.n === 4 && o.outOfMap.withSub === 2 && o.outOfMap.atMatch === 1 && o.outOfMap.byNode.applying === 3 && o.outOfMap.byNode.won === 1, o.outOfMap);
  ok("outOfMap の割合（札あり 50%）", o.outOfMap.subPct === 50, o.outOfMap);
  const ol = substateRateLineOf(o);
  ok("1行に申込の後（地図の外・分母の外）と札ありの数", ol.includes("申込の後（地図の外・分母の外）4（札あり 2）"), ol);
  const oq = substateRateQualityRows(o, "2026-12-29", 14, { alsoAtStage: "all" });
  const oo = oq.find((x) => x.metric === "grasp:substate:out_of_map")!;
  ok("別の行 grasp:substate:out_of_map（all・値は札ありの割合・n は判断・駅ごとの数）", !!oo && oo.scope === "all" && oo.value === 50 && oo.n === 4 && (oo.detail.by_node as Record<string, number>).applying === 3, oo);
  ok("主の行の detail に分母から外した数と本番の段の字", oq[0].detail.out_of_map_n === 4 && oq[0].detail.also_at_stage === "all", oq[0].detail);
  ok("別の行を足しても DB の CHECK の scope に合い、同じ鍵の2行が無い", (() => { const b = qualityDailyRowProblems(oq); return b.badScope.length === 0 && b.dupKeys.length === 0; })());
}

// ── v2 ②: 隣の駅は本番の段（行ごとの alsoOn）が on の時だけ合う側（detail の also_at は残す） ──
{
  const a0 = substateRateOf([{ ar: `${alsoPair.node}||${alsoPair.id}|v2`, writer: "employee" }]);
  const a1 = substateRateOf([{ ar: `${alsoPair.node}||${alsoPair.id}|v2`, writer: "employee", alsoOn: true }]);
  const aF = substateRateOf([{ ar: `${alsoPair.node}||${alsoPair.id}|v2`, writer: "employee", alsoOn: false }]);
  ok("段 off（alsoOn 無し・false）: 合わない・隣の駅 1・合う側 0・offStation に出る", a0.total.atMatch === 0 && a0.total.alsoAt === 1 && a0.total.alsoCounted === 0 && a0.offStation[alsoPair.id] === 1 && aF.total.atMatch === 0 && aF.total.alsoCounted === 0, { a0: a0.total, aF: aF.total });
  ok("段 on（alsoOn true）: 合う 1・隣の駅 1（残す）・合う側 1・offStation に出ない", a1.total.atMatch === 1 && a1.total.alsoAt === 1 && a1.total.alsoCounted === 1 && !(alsoPair.id in a1.offStation), a1);
  ok("段 on でも駅ごとの行に隣の駅の数が残る", a1.byStation[alsoPair.node!]?.alsoAt === 1 && a1.byStation[alsoPair.node!]?.alsoCounted === 1 && a1.byStation[alsoPair.node!]?.atMatch === 1, a1.byStation[alsoPair.node!]);
  // 合わない駅の状態に alsoOn を付けても合う側に入らない（隣の駅の表に無い駅）
  const n1 = substateRateOf([{ ar: `${otherNode}||${netSub.id}|v1`, writer: "employee", alsoOn: true }]);
  ok("隣の駅の表に無い駅は alsoOn でも合わない", n1.total.atMatch === 0 && n1.total.alsoAt === 0 && n1.total.alsoCounted === 0, n1.total);
  // 置き場の駅（家）は alsoOn に関係なく合う・隣の駅に数えない
  const h1 = substateRateOf([{ ar: `${netSub.at}||${netSub.id}|v1`, writer: "employee", alsoOn: true }]);
  ok("家の駅は alsoOn でも隣の駅に数えない", h1.total.atMatch === 1 && h1.total.alsoAt === 0 && h1.total.alsoCounted === 0, h1.total);
  const aq = substateRateQualityRows(a1, "2026-12-29", 14, { alsoAtStage: "all" });
  ok("detail に also_at（残す）と also_counted", aq[0].detail.also_at === 1 && aq[0].detail.also_counted === 1 && aq[0].value === 100, aq[0].detail);
  const al = substateRateLineOf(a1);
  ok("1行に隣の駅と本番の段で合う側の数", al.includes("隣の駅 1（うち本番の段で合う側 1）"), al);
}

// 書き手の字が型の外（壊れた入力）は見張りの外に寄せる（落とさない）
const bad = substateRateOf([{ ar: `${netSub.at}||${netSub.id}|v1`, writer: "boss" as never }]);
ok("型の外の書き手は unwatched", bad.byWriter.unwatched.n === 1 && bad.total.n === 1);
ok("空の入力は全部 0・割合は null", (() => { const e = substateRateOf([]); return e.total.n === 0 && e.total.subPct === null && e.total.atMatchPct === null && Object.keys(e.byStation).length === 0; })());

// ── 変異（数え方を変えたら試験が止まるか・正本の関数を壊した時の写し） ──
// ① 隣の駅を合うに数える（ROUTE_SUBSTATE_ALSO_AT=on の写し）と atMatch が増える＝空の env を渡している事を止める
{
  const sub = SUBSTATES.find((s) => s.id === alsoPair.id)!;
  ok("正本: 空の env では隣の駅は合わない", substateAtMatch(sub, alsoPair.node!, null, {}) === false);
  ok("正本: ROUTE_SUBSTATE_ALSO_AT=on なら合う（この差を alsoAt に別に出している）", substateAtMatch(sub, alsoPair.node!, null, { ROUTE_SUBSTATE_ALSO_AT: "on" }) === true);
}
// ② 表の札だけの状態を net に数える写し（tableOnly を空に）と、表の札だけの駅が net に化ける
ok("表の札だけを網に数えると駅の種類が変わる（変異が見える）", stationSubHomeOf("pickup", { ...DIGEST_SUB_SHAPE, tableOnly: new Set() }) === "net" && stationSubHomeOf("pickup") === "table_only");

// ── 1行と quality_daily の行 ──
const line = substateRateLineOf(r);
ok("1行に判断の数・入る・合う・従業員・竹内さん・辞書に無い 🔴", line.includes("判断 7") && line.includes("入る 6") && line.includes("合う 3") && line.includes("従業員 2/4") && line.includes("竹内さん 0/1") && line.includes("🔴 辞書に無い状態 1"), line);
ok("1行に会話 id・本文の欄が無い（数と駅の id だけ）", !/[0-9a-f]{8}-[0-9a-f]{4}/.test(line));
const q = substateRateQualityRows(r, "2026-12-29");
ok("行は all・employee・takeuchi と申込の後の別の行（n が 0 の書き手は出さない・申込の後の行は毎日出す）・v5 は家が分かれ道の状態がある日だけ後ろに1行", q.map((x) => `${x.metric}/${x.scope}`).join(",") === "grasp:substate/all,grasp:substate/employee,grasp:substate/takeuchi,grasp:substate:out_of_map/all" + (r.homeBranch.n > 0 ? ",grasp:substate:home_branch_miss/all" : ""), { rows: q.map((x) => `${x.metric}/${x.scope}`), hb: r.homeBranch.n });
ok("申込の後が 0 の日の別の行は n 0・値 null", (() => { const x = q.find((y) => y.metric === "grasp:substate:out_of_map")!; return x.n === 0 && x.value === null; })());
ok("all の値は合う率・n は判断", q[0].metric === "grasp:substate" && q[0].value === 42.9 && q[0].n === 7 && q[0].day === "2026-12-29");
ok("どの行にも source（書いた台本）が付く", q.every((x) => x.source === "grasp-hit-daily"));
ok("行は DB の CHECK の scope の名簿に合い、同じ鍵の2行が無い", (() => { const b = qualityDailyRowProblems(q); return b.badScope.length === 0 && b.dupKeys.length === 0; })());
ok("detail に駅ごとの置き場の種類と従業員の数", (q[0].detail.by_station as Record<string, { home: string; emp_n: number }>)[netSub.at].home === "net" && (q[0].detail.by_station as Record<string, { emp_n: number }>)[netSub.at].emp_n >= 1);
const q2 = substateRateQualityRows(substateRateOf([{ ar: `${netSub.at}||${netSub.id}|v1`, writer: "employee" }]), "2026-12-29");
ok("竹内さんの判断が無い日は takeuchi の行を出さない", q2.filter((x) => x.metric === "grasp:substate").map((x) => x.scope).join(",") === "all,employee");

// ── v3 (d): 合わない判断のうち、駅か分かれ道がその状態の葉の入る所にある数（leafOnly・合う数には入れない）（#2081 ■3 の決め ②） ──
{
  const lp = DIGEST_SUB_SHAPE.leafPlaces!;
  ok("v6: 版は 6（12/30 #2081 ③ の v4・#2108 案3 の v5 の上に、12/31 #2175 ③-3 (a) で足す行の数と見張りの葉を足した）", DIGEST_SUBSTATE_VERSION === "digest-substate@6");
  ok("葉の入る所は正本の表から（strategy-table の状態→葉→駅と分かれ道・全部の状態に行）", !!lp && SUBSTATES.every((s) => (lp.get(s.id)?.size ?? 0) > 0) &&
    JSON.stringify([...lp.entries()].map(([k, v]) => [k, [...v].sort()])) === JSON.stringify([...substateLeafPlacesOf(STRATEGY_SUBSTATE_LEAF, STRATEGY_LEAVES).entries()].map(([k, v]) => [k, [...v].sort()])));
  const inMap = (x: string) => (MAIN_ROUTE as readonly string[]).includes(x) && !(x in MAP_NO_SUB_OK);
  const net = SUBSTATES.filter((s) => !SUBSTATE_TABLE_ONLY.has(s.id));
  const pick = net.flatMap((s) => [...(lp.get(s.id) ?? [])].filter((x) => inMap(x) && x !== s.at && !(SUBSTATE_ALSO_AT[s.id] ?? []).includes(x)).map((x) => ({ id: s.id, node: x })))[0];
  const miss = net.flatMap((s) => MAIN_ROUTE.filter((x) => inMap(x) && x !== s.at && !(SUBSTATE_ALSO_AT[s.id] ?? []).includes(x) && !lp.get(s.id)?.has(x)).map((x) => ({ id: s.id, node: x as string })))[0];
  const brPick = net.flatMap((s) => [...(lp.get(s.id) ?? [])].filter((x) => x in ROUTE_BRANCHES && x !== s.at).map((b) => ({ id: s.id, branch: b, node: MAIN_ROUTE.find((y) => inMap(y) && y !== s.at && !(SUBSTATE_ALSO_AT[s.id] ?? []).includes(y) && !lp.get(s.id)?.has(y)) })))
    .find((x) => !!x.node);
  ok("試験の材料が表から取れる（葉にはある駅・葉にも無い駅・葉にある分かれ道）", !!pick && !!miss && !!brPick, { pick, miss, brPick });
  const d = substateRateOf([
    { ar: `${pick.node}||${pick.id}|v3`, writer: "employee" },    // 合わない・葉にはある
    { ar: `${miss.node}||${miss.id}|v3`, writer: "employee" },    // 合わない・葉にも無い
    { ar: `${netSub.at}||${netSub.id}|v3`, writer: "takeuchi" },  // 合う（家）＝葉にあっても数えない
    { ar: `${otherNode}|||v3`, writer: "takeuchi" },               // 札なし
  ]);
  ok("leafOnly は合わない判断で葉の入る所にある時だけ（1）", d.total.leafOnly === 1 && d.byWriter.employee.leafOnly === 1 && d.byWriter.takeuchi.leafOnly === 0, d.total);
  ok("合う数・入る数は leafOnly と別（合う 1・入る 3）", d.total.atMatch === 1 && d.total.withSub === 3, d.total);
  ok("駅ごとにも leafOnly（葉にはある駅 1・葉にも無い駅 0）", d.byStation[pick.node]?.leafOnly === 1 && (pick.node === miss.node || d.byStation[miss.node]?.leafOnly === 0), { p: d.byStation[pick.node], m: d.byStation[miss.node] });
  ok("葉にある分かれ道で合わない判断も leafOnly（駅は葉に無い）", substateRateOf([{ ar: `${brPick!.node}|${brPick!.branch}|${brPick!.id}|v3`, writer: "employee" }]).total.leafOnly === 1, brPick);
  const a1 = substateRateOf([{ ar: `${alsoPair.node}||${alsoPair.id}|v3`, writer: "employee", alsoOn: true }]);
  ok("合う側に数えた隣の駅は leafOnly に入れない", a1.total.atMatch === 1 && a1.total.leafOnly === 0, a1.total);
  ok("辞書に無い状態は leafOnly に入れない", substateRateOf([{ ar: `${pick.node}||no_such_sub|v3`, writer: "employee" }]).total.leafOnly === 0);
  ok("葉の入る所を渡さない形では leafOnly 0（v2 と同じ数）", substateRateOf([{ ar: `${pick.node}||${pick.id}|v3`, writer: "employee" }], { ...DIGEST_SUB_SHAPE, leafPlaces: undefined }).total.leafOnly === 0);
  ok("v2 の行（上の rows）の合う・入る・隣の駅は v3 でも同じ", r.total.atMatch === 3 && r.total.withSub === 6 && r.total.alsoAt === 1 && r.total.unknownSub === 1, r.total);
  const dq = substateRateQualityRows(d, "2026-12-30", 14, { alsoAtStage: "all", placesCheck: { rows: 21, red: false } });
  const all = dq.find((x) => x.metric === "grasp:substate" && x.scope === "all")!, emp = dq.find((x) => x.scope === "employee")!;
  ok("detail に leaf_only（all・書き手・駅ごと）と places_check（all だけ）", all.detail.leaf_only === 1 && emp.detail.leaf_only === 1 &&
    (all.detail.by_station as Record<string, { leaf_only: number }>)[pick.node].leaf_only === 1 && (all.detail.places_check as { rows: number }).rows === 21 && !("places_check" in emp.detail), all.detail);
  ok("placesCheck を渡さない時は null", substateRateQualityRows(d, "2026-12-30").find((x) => x.scope === "all")!.detail.places_check === null);
  ok("1行に leafOnly", substateRateLineOf(d).includes("合わないうち葉の入る所にはある 1"), substateRateLineOf(d));
  ok("行を足しても DB の CHECK の scope に合う", (() => { const b = qualityDailyRowProblems(dq); return b.badScope.length === 0 && b.dupKeys.length === 0; })());
}
// ── v3: 自己点検の本物の入力（本番が読む表そのもの）と、朝の数えで赤が出ない事 ──
{
  const ci = SUBSTATE_PLACES_CHECK_IN;
  ok("自己点検の入力は本番が読む表（合う＝route-record・材料＝apply-route-substate・葉＝strategy-table・状態＝SUBSTATES）",
    ci.matchTable === SUBSTATE_ALSO_AT && ci.materialTable === MATERIAL_ALSO_AT && ci.leafTable === STRATEGY_SUBSTATE_LEAF && ci.leaves === STRATEGY_LEAVES && ci.substates === SUBSTATES && ci.tableOnly === SUBSTATE_TABLE_ONLY);
  ok("地図の置き場は駅と分かれ道の全部", ci.mapPlaces.size === Object.keys(ROUTE_NODES).length + Object.keys(ROUTE_BRANCHES).length && Object.keys(ROUTE_NODES).every((x) => ci.mapPlaces.has(x)) && Object.keys(ROUTE_BRANCHES).every((x) => ci.mapPlaces.has(x)));
  const c = substatePlacesCheckOf(ci);
  ok("本物の表で赤なし（(a)(b)(c) 0・(b) は ③ 12/30 に 4→0）", !substatePlacesRedOf(c) && c.matchNotInLeaves.length === 0, c);
  // v6（#2175 ③-3 (a)）: 足すの表＝route-record が読む表そのもの・書き手に届く札＝許しの名簿 v1 と v2 の和（足す行の札がここにあれば (c) で赤）・段は渡さない（台本が本番の段で足す）
  const allowAll = [...new Set([...SUBSTATE_ALLOW_DEFAULT, ...SUBSTATE_ALLOW_DEFAULT_V2])].sort();
  ok("v6: 自己点検の入力に足すの表（route-record の SUBSTATE_ALSO_AT_ADD）と書き手に届く札（許しの名簿 v1・v2 の和）・段は台本が足す",
    ci.matchAddTable === SUBSTATE_ALSO_AT_ADD && !!ci.writerAllow && JSON.stringify([...ci.writerAllow].sort()) === JSON.stringify(allowAll) && ci.matchAddOn === undefined,
    { allow: ci.writerAllow ? [...ci.writerAllow] : null });
}
// ── v4（12/30・#2081 ③）: 葉に無い合うの置き場の数を1行の物差し grasp:substate:places_not_in_leaves に（台帳 #2093 の門は value だけを読む） ──
{
  const real = substatePlacesSummaryOf(substatePlacesCheckOf(SUBSTATE_PLACES_CHECK_IN));
  const r4 = substateRateOf([{ ar: "pickup||hearing_many_conditions|v4", writer: "takeuchi" }]);
  const q4 = substateRateQualityRows(r4, "2026-12-30", 14, { alsoAtStage: "all", placesCheck: real });
  const p = q4.find((x) => x.metric === DIGEST_SUBSTATE_PLACES_METRIC);
  ok("v4: 物差しの名は grasp:substate:places_not_in_leaves（grasp:substate の頭の下）", DIGEST_SUBSTATE_PLACES_METRIC === "grasp:substate:places_not_in_leaves");
  ok("v4: 本物の表では値 0・n は合うの置き場の行 17・all・書き手 grasp-hit-daily・単位は件・葉に無い所の id は空・赤でない",
    !!p && p.value === 0 && p.n === 17 && p.scope === "all" && p.source === "grasp-hit-daily" && p.detail.unit === "件" && Array.isArray(p.detail.at) && (p.detail.at as string[]).length === 0 && p.detail.red === false && p.detail.version === DIGEST_SUBSTATE_VERSION, p);
  ok("v4: 行は1つ足すだけ（ほかの行は placesCheck を渡さない時と同じ数）", q4.length === substateRateQualityRows(r4, "2026-12-30", 14, { alsoAtStage: "all" }).length + 1);
  const bad = substateRateQualityRows(r4, "2026-12-30", 14, { placesCheck: { match: 17, match_not_in_leaves: 2, match_not_in_leaves_at: ["a@x", "b@y"], red: true } }).find((x) => x.metric === DIGEST_SUBSTATE_PLACES_METRIC);
  ok("v4: 葉に無い置き場がある時は値がその数・赤の印・id の一覧", !!bad && bad.value === 2 && bad.detail.red === true && (bad.detail.at as string[]).join() === "a@x,b@y", bad);
  const unread: Array<[string, Record<string, unknown> | null]> = [["数でない", { match: 17, match_not_in_leaves: "4" }], ["欠け", { rows: 21, red: false }], ["n が無い", { match_not_in_leaves: 0 }], ["null", null]];
  for (const [name, pc] of unread) ok(`v4: 自己点検の数が読めない（${name}）時は行を出さない（推測で 0 にしない）`, !substateRateQualityRows(r4, "2026-12-30", 14, { placesCheck: pc }).some((x) => x.metric === DIGEST_SUBSTATE_PLACES_METRIC));
  ok("v4: 行を足しても DB の CHECK の scope に合う（同じ鍵の2行なし）", (() => { const b = qualityDailyRowProblems(q4); return b.badScope.length === 0 && b.dupKeys.length === 0; })());
}

// ── v5（#2108 案3・統括役 12/30 8時台 OK）: 家が分かれ道の状態の 合う・強い分かれ道が先・合わない ──
{
  ok("v5: 物差しの名は grasp:substate:home_branch_miss（grasp:substate の頭の下）", DIGEST_SUBSTATE_HOME_MISS_METRIC === "grasp:substate:home_branch_miss");
  const allBranches = Object.keys(ROUTE_BRANCHES).sort().join();
  ok("v5: 強い順＋後から開く2つ＝分かれ道の全部（分かれ道を足したら止まる）", [...ROUTE_BRANCH_ORDER, ...ROUTE_BRANCH_LATE].sort().join() === allBranches, { order: ROUTE_BRANCH_ORDER, late: ROUTE_BRANCH_LATE });
  ok("v5: 強い順に重なりなし・後から開く2つは強い順に入らない", new Set(ROUTE_BRANCH_ORDER).size === ROUTE_BRANCH_ORDER.length && !ROUTE_BRANCH_LATE.some((b) => ROUTE_BRANCH_ORDER.includes(b)));
  // 並びの写しは resolveRouteBranch の本文（return の分かれ道の初めて出る順）と同じ＝発言の型どうし・文の網の分かれ道の並べ替えも止める（試験は repo の頭で回す）
  const srcAr = readFileSync("app/lib/apply-route-map.ts", "utf8");
  const fnAt = srcAr.indexOf("export function resolveRouteBranch(");
  const fnEnd = srcAr.indexOf("\nexport function", fnAt + 10);
  const seenOrder: string[] = [];
  for (const m of srcAr.slice(fnAt, fnEnd < 0 ? undefined : fnEnd).matchAll(/branch: "([a-z_]+)"/g)) if (!seenOrder.includes(m[1])) seenOrder.push(m[1]);
  ok("v5: 強い順の写しは resolveRouteBranch の本文の並びと同じ（並べ替え・分かれ道の足し・抜きで止まる）", fnAt >= 0 && seenOrder.join() === ROUTE_BRANCH_ORDER.join(), { seenOrder, order: ROUTE_BRANCH_ORDER });
  // 並びは本物の resolveRouteBranch でも確かめる（2つの引き金を同時に入れて、強い順の先が勝つ）。発言の型どうしは同じ番に並ばない（型は1つ）ので組にしない
  const NOW = Date.parse("2026-12-30T00:00:00Z");
  const TRIG: Partial<Record<RouteBranchId, Partial<ApplyRouteSignals>>> = {
    declined: { stage: "dropped" },
    postponed: { routeType: "postpone_cancel" },
    rank_waiting: { parallelSecond: true },
    competing_estimate: { customerTurnText: "相見積もりで比べています" },
    screening_concern: { sceneId: "S3_screening" },
    negotiation: { routeType: "negotiation" },
    brought_property: { routeType: "brought_property" },
    condition_change: { routeType: "condition_feedback", ledger: { propertiesSentCount: 2 } as ApplyRouteSignals["ledger"] },
    cannot_come_soon: { holdReason: "遠方のため" },
    move_in_later: { farMoveIn: true },
    considering: { routeType: "considering" },
    new_arrival_wait: { searching: { active: true, reason: "watch_promised" } as ApplyRouteSignals["searching"] },
    silent: { lastStaffAtIfStaffLast: new Date(NOW - 10 * 86_400_000).toISOString() },
  };
  const base: ApplyRouteSignals = { stage: "proposing", farMoveIn: false, nowMs: NOW, customerTurnText: "" };
  const keys = Object.keys(TRIG) as RouteBranchId[];
  for (const k of keys) {
    const got = resolveRouteBranch({ ...base, ...TRIG[k] } as ApplyRouteSignals).branch;
    ok(`v5: 引き金 ${k} だけなら ${k}（引き金の作りの確かめ）`, got === k, got);
  }
  let pairs = 0;
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const a = keys[i], b = keys[j];
    if (TRIG[a]!.routeType && TRIG[b]!.routeType) continue;
    const want = ROUTE_BRANCH_ORDER.indexOf(a) < ROUTE_BRANCH_ORDER.indexOf(b) ? a : b;
    const got = resolveRouteBranch({ ...base, ...TRIG[b], ...TRIG[a] } as ApplyRouteSignals).branch;
    pairs++;
    ok(`v5: ${a} と ${b} が同時なら強い順の先（${want}）`, got === want, got);
  }
  ok("v5: 並びを確かめた組が十分ある（13の引き金の組 78 から発言の型どうし 10 を除く）", pairs === 68, pairs);

  // 数え方（fixtures の前提も確かめる: 家が分かれ道の状態と、家が駅の状態）
  ok("v5: 前提 apply_screening_worry の家は screening_concern・brought_vacancy は brought_property・隣の駅に pickup", SUBSTATES.find((x) => x.id === "apply_screening_worry")?.at === "screening_concern" && SUBSTATES.find((x) => x.id === "brought_vacancy")?.at === "brought_property" && (SUBSTATE_ALSO_AT.brought_vacancy ?? []).includes("pickup"));
  const nodeHome = SUBSTATES.find((x) => !(x.at in ROUTE_BRANCHES) && x.at in ROUTE_NODES && !SUBSTATE_TABLE_ONLY.has(x.id) && !(x.at in MAP_NO_SUB_OK))!;
  const hbRows: SubRateIn[] = [
    { ar: "proposing|screening_concern|apply_screening_worry|v1", writer: "employee" },
    { ar: "interested|postponed|apply_screening_worry|v1", writer: "employee" },
    { ar: "estimate|rank_offered|apply_screening_worry|v1", writer: "takeuchi" },
    { ar: "proposing|move_in_later|apply_screening_worry|v1", writer: "employee" },
    { ar: "hearing|-|apply_screening_worry|v1", writer: "unwatched" },
    { ar: "pickup|-|brought_vacancy|v1", writer: "employee", alsoOn: true },
    { ar: "pickup|-|brought_vacancy|v1", writer: "employee", alsoOn: false },
    { ar: "applying|postponed|apply_screening_worry|v1", writer: "employee" },
    { ar: `${nodeHome.at}|-|${nodeHome.id}|v1`, writer: "employee" },
    { ar: "proposing|-|no_such_state|v1", writer: "employee" },
    { ar: "-|considering|proposing_considering|v1", writer: "employee" },
    { ar: "pickup|viewing_lapsed|brought_vacancy|v1", writer: "employee", alsoOn: true },
    { ar: "estimate|viewing_lapsed|apply_screening_worry|v1", writer: "employee" },
    { ar: "", writer: "employee" },
  ];
  const hr = substateRateOf(hbRows);
  const h = hr.homeBranch;
  ok("v5: 数える判断＝家が分かれ道の状態・地図の中・辞書にある（申込の後・家が駅の状態・辞書に無い・ar の無い判断は数えない）", h.n === 10, h);
  ok("v5: 合う 4（家の分かれ道・隣の駅で段が on・駅なしの分かれ道だけ・後から開く分かれ道でも隣の駅）", h.match === 4, h);
  ok("v5: 強い分かれ道が先 2（postponed・rank_offered は screening_concern より先）", h.stronger === 2, h);
  ok("v5: 合わない 4（家より弱い move_in_later・分かれ道なし・隣の駅で段が off・後から開く viewing_lapsed は強い側にしない）", h.miss === 4, h);
  ok("v5: 3つの和は n（強い分かれ道が先を合わないに混ぜない）", h.match + h.stronger + h.miss === h.n);
  ok("v5: 割合（合わない 40%・強い分かれ道が先 20%）", h.missPct === 40 && h.strongerPct === 20, h);
  ok("v5: 状態ごと（apply_screening_worry 6＝合う1・強い2・合わない3／brought_vacancy 3＝合う2・合わない1・多い順）",
    JSON.stringify(h.bySub.apply_screening_worry) === JSON.stringify({ n: 6, match: 1, stronger: 2, miss: 3 }) && JSON.stringify(h.bySub.brought_vacancy) === JSON.stringify({ n: 3, match: 2, stronger: 0, miss: 1 }) && Object.keys(h.bySub)[0] === "apply_screening_worry", h.bySub);
  ok("v5: 今までの数はそのまま（入る 12＝地図の中で札のある判断・合う 5＝家の分かれ道1・隣の駅2・家が駅1・駅なしの分かれ道1）", hr.total.withSub === 12 && hr.total.atMatch === 5, hr.total);
  const rev = substateRateOf(hbRows, { ...DIGEST_SUB_SHAPE, branchOrder: [...ROUTE_BRANCH_ORDER].reverse() }).homeBranch;
  ok("v5: 強い順を逆にすると強い分かれ道が先が入れ替わる（並びを本当に使っている）", rev.stronger === 1 && rev.miss === 5 && rev.match === 4, rev);
  const line = substateRateLineOf(hr, 14);
  ok("v5: 朝の1行に 合わない と 強い分かれ道が先 を別の数で出す", line.includes("家が分かれ道の状態 10: 合わない 4（40%）・強い分かれ道が先 2（線の数の外・別に数える）"), line);
  const line0 = substateRateLineOf(substateRateOf([]), 14);
  ok("v5: 判断が無い日も朝の1行に強い分かれ道が先の数を必ず出す（0 と書く）", line0.includes("家が分かれ道の状態 0: 合わない 0（-%）・強い分かれ道が先 0（線の数の外・別に数える）"), line0);
  const hq = substateRateQualityRows(hr, "2026-12-30", 14, { alsoAtStage: "all" });
  const hm = hq.find((x) => x.metric === DIGEST_SUBSTATE_HOME_MISS_METRIC);
  ok("v5: 物差しの行（all・値は合わないの割合・n は判断・書き手 grasp-hit-daily・単位 %）", !!hm && hm.scope === "all" && hm.value === 40 && hm.n === 10 && hm.source === "grasp-hit-daily" && hm.detail.unit === "%" && hm.detail.version === DIGEST_SUBSTATE_VERSION, hm); // 12/31 #2175: 版は定数で見る（v6 で版が上がった）
  ok("v5: 行の detail に強い分かれ道が先の数と割合・合う・合わない・状態ごとを必ず残す", !!hm && hm.detail.stronger === 2 && hm.detail.stronger_pct === 20 && hm.detail.match === 4 && hm.detail.miss === 4 && (hm.detail.by_sub as Record<string, { stronger: number }>).apply_screening_worry.stronger === 2, hm?.detail);
  ok("v5: 判断が無い日は物差しの行を出さない（推測で 0 にしない）", !substateRateQualityRows(substateRateOf([{ ar: "pickup||hearing_many_conditions|v1", writer: "takeuchi" }]), "2026-12-30", 14).some((x) => x.metric === DIGEST_SUBSTATE_HOME_MISS_METRIC));
  ok("v5: 行を足しても DB の CHECK の scope に合う（同じ鍵の2行なし）", (() => { const b = qualityDailyRowProblems(hq); return b.badScope.length === 0 && b.dupKeys.length === 0; })());
}

// ── v6（#2175 ③-3 (a)）: 足す行の置き場（入れ子: 隣の駅と足す行の両方の段が on の行だけ合う側）・覆いが増えた分 add_counted・見張りの葉 off_station_at（札@駅・書き手ごと） ──
{
  const ar = "pickup||cost_over_budget|v2"; // 足す行（全部の記録の竹内さんの番 4）
  const off0 = substateRateOf([{ ar, writer: "employee", alsoOn: true }]);
  const offA = substateRateOf([{ ar, writer: "employee", addOn: true }]);
  const on1 = substateRateOf([{ ar, writer: "employee", alsoOn: true, addOn: true }]);
  ok("v6: 足す行の段 off（隣の駅だけ on）: 合わない・addAt 1・addCounted 0・offStation に出る", off0.total.atMatch === 0 && off0.total.addAt === 1 && off0.total.addCounted === 0 && off0.offStation.cost_over_budget === 1, off0.total);
  ok("v6: 入れ子（隣の駅 off・足す行だけ on）は合わない", offA.total.atMatch === 0 && offA.total.addAt === 1 && offA.total.addCounted === 0, offA.total);
  ok("v6: 両方 on: 合う 1・addCounted 1（覆いが増えた分）・offStation と見張りの葉に出ない・隣の駅の数には入れない",
    on1.total.atMatch === 1 && on1.total.addAt === 1 && on1.total.addCounted === 1 && on1.total.alsoAt === 0 && !("cost_over_budget" in on1.offStation) && !("cost_over_budget@pickup" in on1.offStationAt), on1.total);
  const cob = SUBSTATES.find((s) => s.id === "cost_over_budget")!;
  const sameAsProd = (env: Record<string, string>, rr: ReturnType<typeof substateRateOf>) => substateAtMatch(cob, "pickup", null, env) === (rr.total.atMatch === 1);
  ok("v6: 本番の判断書の合う（substateAtMatch）と同じ答え（足す off／入れ子／両方 on）", sameAsProd({ ROUTE_SUBSTATE_ALSO_AT: "on" }, off0) && sameAsProd({ SUBSTATE_MATCH_ADD: "on" }, offA) && sameAsProd({ ROUTE_SUBSTATE_ALSO_AT: "on", SUBSTATE_MATCH_ADD: "on" }, on1));
  const home1 = substateRateOf([{ ar: `${cob.at}||cost_over_budget|v2`, writer: "employee", alsoOn: true, addOn: true }]);
  ok("v6: 家の駅は足す行に数えない", home1.total.atMatch === 1 && home1.total.addAt === 0, home1.total);
  const also1 = substateRateOf([{ ar: "proposing||cost_over_budget|v2", writer: "employee", alsoOn: true, addOn: true }]);
  ok("v6: 隣の駅（合うの列）は足す行に数えない（重ねない）", also1.total.alsoAt === 1 && also1.total.addAt === 0 && also1.total.atMatch === 1, also1.total);
  const not1 = substateRateOf([{ ar: "pickup||viewing_dates|v2", writer: "employee", alsoOn: true, addOn: true }]);
  ok("v6: 足す行に無い 札@駅（内覧の日程@ピックアップ）は両方 on でも合わない", not1.total.atMatch === 0 && not1.total.addAt === 0, not1.total);
  const wv = substateRateOf([
    { ar, writer: "employee", alsoOn: true }, { ar, writer: "takeuchi", alsoOn: true }, { ar, writer: "unwatched", alsoOn: true },
    { ar: "pickup||viewing_dates|v2", writer: "none", alsoOn: true }, { ar: "-|considering|cost_over_budget|v2", writer: "employee", alsoOn: true },
  ]);
  ok("v6: 見張りの葉（札@駅・書き手ごと・足す行の置き場の数・多い順・駅の無い分かれ道だけは 札@-）",
    JSON.stringify(wv.offStationAt["cost_over_budget@pickup"]) === JSON.stringify({ n: 3, takeuchi: 1, employee: 1, none: 0, unwatched: 1, addAt: 3 }) &&
    JSON.stringify(wv.offStationAt["viewing_dates@pickup"]) === JSON.stringify({ n: 1, takeuchi: 0, employee: 0, none: 1, unwatched: 0, addAt: 0 }) &&
    wv.offStationAt["cost_over_budget@-"]?.n === 1 && Object.keys(wv.offStationAt)[0] === "cost_over_budget@pickup", wv.offStationAt);
  ok("v6: 見張りの葉の和は offStation の和と同じ（札ごと）", Object.entries(wv.offStation).every(([id, k]) => Object.entries(wv.offStationAt).filter(([x]) => x.startsWith(`${id}@`)).reduce((a, [, e]) => a + e.n, 0) === k), { off: wv.offStation, at: wv.offStationAt });
  const q6 = substateRateQualityRows(on1, "2026-12-31", 14, { alsoAtStage: "all", matchAddStage: "all" });
  ok("v6: detail に覆いが増えた分（add_counted）・足す行の置き場（add_at）・段の字・見張りの葉・#2175 の注", q6[0].detail.add_counted === 1 && q6[0].detail.add_at === 1 && q6[0].detail.match_add_stage === "all" && typeof q6[0].detail.off_station_at === "object" && String(q6[0].detail.note).includes("#2175"), q6[0].detail);
  const q0 = substateRateQualityRows(off0, "2026-12-31", 14, { alsoAtStage: "all" });
  ok("v6: 段の字を渡さない時は null・off の日は add_counted 0（値は合わないまま）", q0[0].detail.match_add_stage === null && q0[0].detail.add_counted === 0 && q0[0].detail.add_at === 1 && q0[0].value === 0, q0[0].detail);
  const st6 = (q6[0].detail.by_station as Record<string, { add_at: number; add_counted: number }>).pickup;
  ok("v6: 駅ごとにも足す行の数", st6?.add_at === 1 && st6?.add_counted === 1, st6);
  const l6 = substateRateLineOf(on1, 14);
  ok("v6: 朝の1行に足す置き場と覆いが増えた分", l6.includes("足す置き場（#2175 ③-3 (a)）1（うち本番の段で合う側 1＝覆いが増えた分）"), l6);
  const lw = substateRateLineOf(wv, 14);
  ok("v6: 朝の1行に置き場の外の上位（札@駅・竹内さんと従業員の数）", lw.includes("置き場の外の上位 cost_over_budget@pickup 3（竹内さん 1・従業員 1）"), lw);
  // 入れ子: 今までの組の行（alsoOn の無い行）に addOn を付けても数は同じ
  const r6 = substateRateOf(rows.map((x) => ({ ...x, addOn: true })));
  ok("v6: alsoOn の無い行に addOn を付けても v5 と同じ数（合う・入る・隣の駅・覆い 0）", r6.total.atMatch === r.total.atMatch && r6.total.withSub === r.total.withSub && r6.total.alsoAt === r.total.alsoAt && r6.total.addCounted === 0 && JSON.stringify(r6.offStation) === JSON.stringify(r.offStation));
}

// v8 の配線（#2175 ③-3 (a)・scripts/grasp-hit-daily.ts）: 足す行の段も本番と同じ読み方（行ごと・既定 off）・(b) に足す行を数えるのは本番の段がどこかで off でない時・detail に段の字
{
  const src = readFileSync("scripts/grasp-hit-daily.ts", "utf8").replace(/\r\n/g, "\n");
  const rowsAt = src.indexOf("const rows: SubRateIn[] = decisions.map((d) => ({");
  const rowBody = rowsAt < 0 ? "" : src.slice(rowsAt, src.indexOf("}));", rowsAt));
  ok("v8 配線: 行ごとに addOn を本番と同じ stageOn で読む（既定 off・alsoOn と同じ行の中＝入れ子は数えの側）",
    rowBody.includes('alsoOn: stageOn("ROUTE_SUBSTATE_ALSO_AT", d.conversation_id ?? null, prodEnv, overrides, { kind: "off" }),') &&
    rowBody.includes('addOn: stageOn("SUBSTATE_MATCH_ADD", d.conversation_id ?? null, prodEnv, overrides, { kind: "off" }),'));
  ok("v8 配線: 自己点検の (b) に足す行を数えるのは本番の段がどこかで off でない時だけ",
    src.includes('const matchAddAny = stageOf("SUBSTATE_MATCH_ADD", prodEnv, overrides, { kind: "off" }).kind !== "off";') &&
    src.includes("substatePlacesCheckOf({ ...SUBSTATE_PLACES_CHECK_IN, matchAddOn: matchAddAny })"));
  ok("v8 配線: 朝の行の detail に段の字（match_add_stage）を渡す・段の字は段の表から（無ければ本番の組・無ければ off（既定））",
    src.includes("substateRateQualityRows(rate, day, days, { alsoAtStage, matchAddStage, placesCheck: substatePlacesSummaryOf(placesCheck) })") &&
    src.includes('const matchAddStage = overrides.find((o) => o.switch_name === "SUBSTATE_MATCH_ADD")?.stage ?? (prodEnv.SUBSTATE_MATCH_ADD ? `env:${prodEnv.SUBSTATE_MATCH_ADD}` : "off（既定）");'));
}

console.log(`digest-substate-rate ok ${n}`);
