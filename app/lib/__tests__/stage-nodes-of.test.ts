// 段→駅の集まり STAGE_NODES_OF と駅の照らし sameStation（台帳 #2095・作業員W2・2026-12-31・LLM 0・DB 0）
// 実行: npx tsx app/lib/__tests__/stage-nodes-of.test.ts
//   ① 表の鍵＝全部の段（customer-state の STAGE_LABEL の鍵）・値は地図の駅だけ・同じ駅を2回書かない
//   ② 同じ写し方: 全部の段×全部の型＋空×探す印×台帳で resolveRouteNode を回し、段ごとに出た駅の集まり＝表（多くも少なくもない）
//   ③ 回し方が決まりの入口を全部回している: resolveRouteNode の入口は4つ（stage・searching・ledger・routeType）・中で読む欄は ledger の2つと searching の reason だけ
//      （入口や読む欄が増えたら止まる＝②の回し方を広げてから表を直す）
//   ④ sameStation: 段の語は表で照らす（全部の段×全部の駅）・段の語でない状態の語と知らない語は今まで通り
//      （12/30 の main cead28b90 の写しと全部の語×全部の駅で比べ、違うのは first×hearing の1組だけ）・駅1つに寄せる stationOf は変わらない
//   ⑤ 実物: 12/29 22:11 の写し（sg×表の駅・数と駅の id だけ）で 148 のうち同じ 131→146・first→hearing の外れ 15→0・残る違い2つ（線の外）
//   ⑥ 自己点検: 悪い表（first から hearing を抜く・出ない駅を足す・段に無い鍵）と悪い決まり（場合分けを足した写し）と、読む欄を足した決まりの字を止める
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { STAGE_NODES_OF, ROUTE_NODES, resolveRouteNode, type RouteNodeId } from "../apply-route-map";
import { sameStation, SEARCHING_NODES, stationOf } from "../route-record";
import { STAGE_LABEL, type CustomerStage } from "../customer-state";
import { ROUTE_TYPE_JA, type RouteType } from "../brain-route-type";
export {};
let passed = 0, failed = 0;
const t = (name: string, ok: boolean, extra?: unknown) => { if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.log(`  ✗ ${name}`, extra ?? ""); } };

const STAGES = Object.keys(STAGE_LABEL) as CustomerStage[];
const NODES = Object.keys(ROUTE_NODES) as RouteNodeId[];
const TYPES: Array<RouteType | null> = [...(Object.keys(ROUTE_TYPE_JA) as RouteType[]), null];
type SearchIn = { active: boolean; reason: "pickup_promised" | "watch_promised" | "sent_after_focus" | null } | null;
const SEARCH_MARKS: SearchIn[] = [
  null, { active: true, reason: null }, { active: false, reason: null },
  { active: true, reason: "pickup_promised" }, { active: true, reason: "watch_promised" }, { active: true, reason: "sent_after_focus" },
];
type LedgerIn = { propertiesSentCount?: number; pickupPromisedUnfulfilled?: boolean; estimateSent?: boolean; conditionAsked?: boolean } | null;
const LEDGERS: LedgerIn[] = [
  null, {}, { propertiesSentCount: 0, pickupPromisedUnfulfilled: false }, { propertiesSentCount: 1 }, { propertiesSentCount: 3, pickupPromisedUnfulfilled: false },
  { pickupPromisedUnfulfilled: true }, { propertiesSentCount: 2, pickupPromisedUnfulfilled: true }, { estimateSent: true }, { conditionAsked: true },
];
type ResolveIn = { stage: CustomerStage | null; routeType: RouteType | null; searching: SearchIn; ledger: LedgerIn };
type Resolve = (s: ResolveIn) => { node: string | null };
const realResolve: Resolve = (s) => resolveRouteNode(s as never);

/** 決まりを全部の入口で回して、段ごとに出た駅の集まり */
function reachedOf(resolve: Resolve): Map<CustomerStage, Set<string>> {
  const out = new Map<CustomerStage, Set<string>>();
  for (const stage of STAGES) {
    const got = new Set<string>();
    for (const routeType of TYPES) for (const searching of SEARCH_MARKS) for (const ledger of LEDGERS) {
      const n = resolve({ stage, routeType, searching, ledger }).node;
      if (n) got.add(n);
    }
    out.set(stage, got);
  }
  return out;
}
/** 表と決まりの食い違い（段ごと: 決まりは出すが表に無い駅・表にあるが決まりは出さない駅・段に無い鍵） */
function tableMismatchesOf(table: Readonly<Record<string, readonly string[]>>, resolve: Resolve): string[] {
  const out: string[] = [];
  const reached = reachedOf(resolve);
  for (const st of STAGES) {
    const want = new Set(table[st] ?? []);
    const got = reached.get(st) ?? new Set<string>();
    for (const n of got) if (!want.has(n)) out.push(`${st}: 決まりは ${n} を出すが表に無い`);
    for (const n of want) if (!got.has(n)) out.push(`${st}: 表の ${n} を決まりは出さない`);
  }
  for (const k of Object.keys(table)) if (!(STAGES as string[]).includes(k)) out.push(`表の鍵 ${k} は段に無い`);
  return out;
}
const TABLE = STAGE_NODES_OF as Readonly<Record<string, readonly string[]>>;

console.log("① 表の形");
t("表の鍵＝全部の段（多くも少なくもない）", JSON.stringify(Object.keys(TABLE).sort()) === JSON.stringify([...STAGES].sort()), Object.keys(TABLE));
{
  const notNode = Object.entries(TABLE).flatMap(([k, v]) => v.filter((n) => !(NODES as string[]).includes(n)).map((n) => `${k}:${n}`));
  t("値は地図の駅だけ", notNode.length === 0, notNode);
  const dup = Object.entries(TABLE).filter(([, v]) => new Set(v).size !== v.length).map(([k]) => k);
  t("同じ駅を2回書かない", dup.length === 0, dup);
}
t("回す物が空でない（段・駅・型は表から取る＝増えたら自動で回す）", STAGES.includes("first") && STAGES.includes("dropped") && NODES.includes("hearing") && TYPES.includes("condition_feedback") && TYPES.includes(null), { stages: STAGES.length, nodes: NODES.length, types: TYPES.length - 1 });

console.log("② 同じ写し方（resolveRouteNode を全部の入口で回す）");
{
  const mis = tableMismatchesOf(TABLE, realResolve);
  t("段ごとに出た駅の集まり＝表", mis.length === 0, mis);
  const reached = reachedOf(realResolve);
  t("first は inquiry と hearing（初回で条件の答え）", JSON.stringify([...(reached.get("first") ?? [])].sort()) === JSON.stringify(["hearing", "inquiry"]), [...(reached.get("first") ?? [])]);
  t("searching は hearing・pickup・proposing", JSON.stringify([...(reached.get("searching") ?? [])].sort()) === JSON.stringify(["hearing", "pickup", "proposing"]));
  t("dropped は駅が無い（表も空）", (reached.get("dropped")?.size ?? -1) === 0 && TABLE.dropped.length === 0);
  t("段が空なら駅も空", resolveRouteNode({ stage: null } as never).node === null);
}

console.log("③ 回し方が決まりの入口を全部回している（決まりの字）");
const rd = (...p: string[]) => readFileSync(join(__dirname, ...p), "utf8").replace(/\r\n/g, "\n");
const MAP_SRC = rd("..", "apply-route-map.ts");
const SIG = "export function resolveRouteNode(s: Pick<ApplyRouteSignals, \"stage\" | \"searching\" | \"ledger\" | \"routeType\">): { node: RouteNodeId | null; why: string | null } {";
/** 決まりの字から、入口の形と中で読む欄を確かめる（回し方の外の入口・欄があれば理由を返す） */
function resolverShapeProblemOf(src: string): string | null {
  const at = src.indexOf(SIG);
  if (at < 0) return "resolveRouteNode の入口の形が変わった（回し方を広げてから表と試験を直す）";
  const end = src.indexOf("\n}\n", at);
  if (end < 0) return "resolveRouteNode の終わりが見つからない";
  const body = src.slice(at + SIG.length, end);
  const readL = [...new Set([...body.matchAll(/s\.ledger\?\.(\w+)/g)].map((m) => m[1]))].sort();
  const readS = [...new Set([...body.matchAll(/s\.searching\?\.(\w+)/g)].map((m) => m[1]))].sort();
  const readTop = [...new Set([...body.matchAll(/\bs\.(\w+)/g)].map((m) => m[1]))].sort();
  if (JSON.stringify(readL) !== JSON.stringify(["pickupPromisedUnfulfilled", "propertiesSentCount"])) return `台帳の読む欄が変わった（${readL.join("・")}）`;
  if (JSON.stringify(readS) !== JSON.stringify(["reason"])) return `探す印の読む欄が変わった（${readS.join("・")}）`;
  if (JSON.stringify(readTop) !== JSON.stringify(["ledger", "routeType", "searching", "stage"])) return `入口の読む欄が変わった（${readTop.join("・")}）`;
  if (/\bs\[/.test(body) || /\.\.\.s\b/.test(body)) return "入口を欄の名前でなく読んでいる";
  return null;
}
t("今の決まりの字は回し方の内", resolverShapeProblemOf(MAP_SRC) === null, resolverShapeProblemOf(MAP_SRC));
t("表は決まりのすぐ後に1つ（読むのは照らしだけ・決まりは表を読まない）", (() => {
  const at = MAP_SRC.indexOf(SIG), tb = MAP_SRC.indexOf("export const STAGE_NODES_OF");
  const end = MAP_SRC.indexOf("\n}\n", at);
  return at > 0 && tb > end && tb - end < 900 && MAP_SRC.split("STAGE_NODES_OF").length === 2 && !MAP_SRC.slice(at, end).includes("STAGE_NODES_OF");
})());
t("回し方は探す印の reason を全部回す", JSON.stringify([...new Set(SEARCH_MARKS.map((x) => x?.reason ?? null))].sort()) === JSON.stringify([null, "pickup_promised", "sent_after_focus", "watch_promised"].sort()));

console.log("④ sameStation（段の語は表で・ほかは今まで通り）");
{
  const bad: string[] = [];
  for (const st of STAGES) for (const n of NODES) if (sameStation(n, st) !== TABLE[st].includes(n)) bad.push(`${st}×${n}`);
  t("全部の段×全部の駅で、表と同じ", bad.length === 0, bad);
  // 12/30 の main（cead28b90）の写し＝今までの照らし（変わらない事を止めるための写し・直さない）
  const OLD_STATUS_TO_NODE: Record<string, string> = {
    hearing: "hearing", inquiry: "inquiry", new: "inquiry", first_reply: "inquiry",
    searching: "pickup", pickup: "pickup", proposing: "proposing", interested: "interested",
    estimate: "estimate", estimating: "estimate", viewing: "viewing_arrange", viewing_arrange: "viewing_arrange",
    viewing_scheduled: "viewing_scheduled", viewed: "viewed", apply_prep: "apply_prep", applying: "applying", application: "applying", screening: "applying",
    contract: "won", closed_won: "won", won: "won",
    first: "inquiry", viewing_arranging: "viewing_arrange", estimate_sent: "estimate",
  };
  const oldSame = (node: string | null | undefined, stageWord: string | null | undefined): boolean | null => {
    const w = String(stageWord ?? "").trim();
    if (!node || !w) return null;
    if (w === "searching") return ["hearing", "pickup", "proposing"].includes(node);
    const n = OLD_STATUS_TO_NODE[w];
    return n ? n === node : node === w;
  };
  const words = [...new Set([...Object.keys(OLD_STATUS_TO_NODE), ...STAGES, "", " ", "x", "zzz", " first ", "FIRST", "constructor", "toString", "__proto__"])];
  const nodes: Array<string | null> = [...NODES, null, "", "x"];
  const diff: string[] = [];
  for (const w of words) for (const n of nodes) if (sameStation(n, w) !== oldSame(n, w)) diff.push(`${JSON.stringify(w)}×${JSON.stringify(n)}`);
  t("今までの照らしと違うのは first×hearing（と前後の空白つきの first×hearing）だけ", JSON.stringify(diff) === JSON.stringify(['"first"×"hearing"', '" first "×"hearing"']), diff);
  t("first×hearing は同じ・first×inquiry も同じ・first×pickup は違う", sameStation("hearing", "first") === true && sameStation("inquiry", "first") === true && sameStation("pickup", "first") === false);
  t("段の語でない状態の語は今まで通り（new は inquiry だけ・screening は applying）", sameStation("inquiry", "new") === true && sameStation("hearing", "new") === false && sameStation("applying", "screening") === true);
  t("空は null のまま", sameStation(null, "first") === null && sameStation("hearing", null) === null && sameStation("hearing", "  ") === null);
  t("SEARCHING_NODES は表の searching と同じ（3つ）", JSON.stringify(SEARCHING_NODES) === JSON.stringify(["hearing", "pickup", "proposing"]) && SEARCHING_NODES === STAGE_NODES_OF.searching);
  t("駅1つに寄せる stationOf は変わらない（first は inquiry・searching は pickup）", stationOf({ checkpointStage: "first" }).node === "inquiry" && stationOf({ status: "searching" }).node === "pickup" && stationOf({ status: "new" }).node === "inquiry");
}

console.log("⑤ 実物（12/29 22:11 の写し・sg×表の駅・空と駅なしを除く・数と駅の id だけ）");
{
  const CROSS_1229: Record<string, Record<string, number>> = {
    proposing: { proposing: 26 }, searching: { pickup: 32, hearing: 8 }, interested: { interested: 11, estimate: 1 }, estimate_sent: { estimate: 13 },
    first: { hearing: 15, inquiry: 17 }, viewing_scheduled: { viewing_scheduled: 11, viewed: 1 }, viewing_arranging: { viewing_arrange: 12 }, viewed: { viewed: 1 },
  };
  const cells = Object.entries(CROSS_1229).flatMap(([sg, row]) => Object.entries(row).map(([node, n]) => ({ sg, node, n })));
  const total = cells.reduce((a, c) => a + c.n, 0);
  const sameOld = cells.filter((c) => c.sg === "first" ? c.node === "inquiry" : c.sg === "searching" ? ["hearing", "pickup", "proposing"].includes(c.node) : c.sg === "estimate_sent" ? c.node === "estimate" : c.sg === "viewing_arranging" ? c.node === "viewing_arrange" : c.node === c.sg).reduce((a, c) => a + c.n, 0);
  const sameNew = cells.filter((c) => sameStation(c.node, c.sg) === true).reduce((a, c) => a + c.n, 0);
  const restNew = cells.filter((c) => sameStation(c.node, c.sg) === false).map((c) => `${c.sg}→${c.node} ${c.n}`);
  t("148 のうち 同じ 131 → 146", total === 148 && sameOld === 131 && sameNew === 146, { total, sameOld, sameNew });
  t("first→hearing の外れ 15 → 0（【線】）", cells.filter((c) => c.sg === "first" && c.node === "hearing" && sameStation(c.node, c.sg) === false).reduce((a, c) => a + c.n, 0) === 0);
  t("残る違いは2つ（写し方の外・線の外）", JSON.stringify(restNew) === JSON.stringify(["interested→estimate 1", "viewing_scheduled→viewed 1"]), restNew);
}

console.log("⑥ 自己点検（悪い表・悪い決まり・読む欄を足した字を止める）");
{
  const m1 = tableMismatchesOf({ ...TABLE, first: ["inquiry"] }, realResolve);
  t("first から hearing を抜いた表を止める", m1.includes("first: 決まりは hearing を出すが表に無い"), m1);
  const m2 = tableMismatchesOf({ ...TABLE, interested: ["interested", "estimate"] }, realResolve);
  t("決まりが出さない駅を足した表を止める", m2.includes("interested: 表の estimate を決まりは出さない"), m2);
  const m3 = tableMismatchesOf({ ...TABLE, foo: ["won"] }, realResolve);
  t("段に無い鍵の表を止める", m3.includes("表の鍵 foo は段に無い"), m3);
  const m4 = tableMismatchesOf(TABLE, (s) => (s.stage === "interested" && s.routeType === "estimate_request" ? { node: "estimate" } : realResolve(s)));
  t("場合分けを足した決まり（気に入った＋見積の頼み→見積）を止める", m4.includes("interested: 決まりは estimate を出すが表に無い"), m4);
  const m5 = tableMismatchesOf(TABLE, (s) => (s.stage === "first" ? { node: "inquiry" } : realResolve(s)));
  t("場合分けを消した決まり（first は全部 inquiry）を止める", m5.includes("first: 表の hearing を決まりは出さない"), m5);
  const sigAt = MAP_SRC.indexOf(SIG);
  const addRead = MAP_SRC.slice(0, sigAt + SIG.length) + "\n  if (s.ledger?.estimateSent && s.stage === \"interested\") return { node: \"estimate\", why: \"x\" };" + MAP_SRC.slice(sigAt + SIG.length);
  t("台帳の読む欄を足した決まりの字を止める", /台帳の読む欄が変わった/.test(String(resolverShapeProblemOf(addRead))), resolverShapeProblemOf(addRead));
  const addTop = MAP_SRC.slice(0, sigAt + SIG.length) + "\n  if (s.customerTurnText) return { node: \"hearing\", why: \"x\" };" + MAP_SRC.slice(sigAt + SIG.length);
  t("入口の読む欄を足した決まりの字を止める", /入口の読む欄が変わった/.test(String(resolverShapeProblemOf(addTop))), resolverShapeProblemOf(addTop));
  const wider = MAP_SRC.replace(SIG, SIG.replace("\"routeType\">", "\"routeType\" | \"customerTurnText\">"));
  t("入口を広げた決まりの字を止める", /入口の形が変わった/.test(String(resolverShapeProblemOf(wider))), resolverShapeProblemOf(wider));
  const addSearch = MAP_SRC.slice(0, sigAt + SIG.length) + "\n  if (s.searching?.active === false) return { node: \"hearing\", why: \"x\" };" + MAP_SRC.slice(sigAt + SIG.length);
  t("探す印の読む欄を足した決まりの字を止める", /探す印の読む欄が変わった/.test(String(resolverShapeProblemOf(addSearch))), resolverShapeProblemOf(addSearch));
}

console.log(`\nstage-nodes-of: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
