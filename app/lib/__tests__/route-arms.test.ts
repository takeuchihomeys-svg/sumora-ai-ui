// app/lib/__tests__/route-arms.test.ts — 申込までの地図の駅の中の分かれ道の腕（台帳 #1696 段2・2026-12-25 作業員W1・純関数・DB/LLM なし）
// 実行: npx tsx app/lib/__tests__/route-arms.test.ts（リポジトリの根から）
// 見る物（文言の有無でなく形）: 腕を持つ駅・既定は1本で番への返し・番の腕と時刻の腕の分け・合流（腕の先から本線で申込準備へ）・待つ腕に誘いの AIX が無い・
//   作戦の表の葉と合う（葉が在る・駅が葉の駅・進める／待つが同じ・AIX が葉の手にある・葉から合流に着く）・選び方（routeArmOf）・
//   ブレインの材料は変わらない（腕を外した地図と材料の文が同じ・brain-core は腕を読まない）・悪い地図を止める自己点検
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ROUTE_NODES, MAIN_ROUTE, ROUTE_ARM_INVITE_AIX, routeArmOf, routeTimedArmsOf, validateRouteArms, buildApplyRouteBrainText,
  type RouteNode, type RouteArm, type RouteNodeId,
} from "../apply-route-map";
import { strategyLeaf, strategyPathToJoin, type StrategyMove } from "../strategy-table";
import { ROUTE_TYPE_JA, type RouteType } from "../brain-route-type";

let ok = 0;
let ng = 0;
const t = (name: string, cond: boolean, info?: unknown) => {
  if (cond) ok++;
  else { ng++; console.error(`NG ${name}`, info === undefined ? "" : JSON.stringify(info)); }
};
const WAIT_CLOSES = new Set(["answer", "wait", "promise", "ask"]);
const aixOf = (ms: readonly StrategyMove[]) => ms.filter((m): m is Extract<StrategyMove, { kind: "aix" }> => m.kind === "aix").map((m) => m.aix);
const withArms = Object.values(ROUTE_NODES).filter((n) => n.arms?.length);
const allArms = withArms.flatMap((n) => (n.arms ?? []).map((a) => ({ node: n, a })));
const ROUTE_TYPES = Object.keys(ROUTE_TYPE_JA) as RouteType[];

// ── 1. 形（分かれ道・既定・番と時刻・合流） ──
t("腕を持つ駅は内覧予定と内覧後（#1696 段2）", withArms.map((n) => n.id).sort().join() === "viewed,viewing_scheduled", withArms.map((n) => n.id));
t("今の地図の自己点検は空", validateRouteArms().length === 0, validateRouteArms());
for (const n of withArms) {
  const arms = n.arms ?? [];
  const def = arms.filter((a) => a.default);
  t(`${n.id}: 腕は2本以上（分かれ道）`, arms.length >= 2);
  t(`${n.id}: 既定の腕は1本で、番への返し・待つ・条件なし`, def.length === 1 && def[0].trigger === "turn" && def[0].push === "待つ" && !def[0].cond, def);
  t(`${n.id}: 既定の腕は同じ駅にとどまる（待つ）`, def[0]?.to === n.id);
}
{
  const greet = (ROUTE_NODES.viewing_scheduled.arms ?? []).filter((a) => a.step.aix.includes("greeting_viewing"));
  t("内覧予定: 当日のご挨拶は時刻の腕1本（番への返しではない）", greet.length === 1 && greet[0].trigger === "time" && greet[0].cond?.timed === "viewing_day" && !greet[0].default, greet);
  t("内覧予定: 番への返しの腕は既定だけ（合図で分かれる形はまだ無い）", (ROUTE_NODES.viewing_scheduled.arms ?? []).filter((a) => a.trigger === "turn").length === 1);
  const apply = (ROUTE_NODES.viewed.arms ?? []).filter((a) => a.step.aix.includes("application_push"));
  t("内覧後: 申込へ！は申込の意思の番の腕だけ（進める）", apply.length === 1 && !apply[0].default && apply[0].trigger === "turn" && apply[0].cond?.turnTypes?.join() === "apply_intent" && apply[0].push === "進める", apply);
  t("内覧後: 申込の腕の先は申込準備", apply[0]?.to === "apply_prep");
}
const reachesApplyPrep = (from: RouteNodeId, nodes: Readonly<Record<string, RouteNode>> = ROUTE_NODES) => {
  let c: RouteNodeId | null = from;
  for (let i = 0; c && c !== "apply_prep" && i < 20; i++) c = nodes[c]?.nextNode ?? null;
  return c === "apply_prep";
};
t("腕の先は全部 本線で申込準備に着く（合流）", allArms.every(({ a }) => reachesApplyPrep(a.to)), allArms.map(({ a }) => `${a.id}→${a.to}`));
t("腕の先は同じ駅か本線の先（戻らない・申込準備を飛ばさない）", allArms.every(({ node, a }) => MAIN_ROUTE.indexOf(a.to) >= MAIN_ROUTE.indexOf(node.id) && MAIN_ROUTE.indexOf(a.to) <= MAIN_ROUTE.indexOf("apply_prep")));
t("待つ腕に誘いの AIX は無い", allArms.every(({ a }) => a.push !== "待つ" || !a.step.aix.some((x) => ROUTE_ARM_INVITE_AIX.includes(x))));
t("腕の id は地図の中で1つずつ", new Set(allArms.map(({ a }) => a.id)).size === allArms.length);

// ── 2. 作戦の表の葉と合う（地図は作戦の表を import しない＝ここで突き合わせる） ──
for (const { node, a } of allArms) {
  const l = strategyLeaf(a.leaf);
  t(`${a.id}: 葉 ${a.leaf} が作戦の表に在る`, !!l);
  if (!l) continue;
  t(`${a.id}: 駅 ${node.id} が葉の駅`, l.stations.includes(node.id), l.stations);
  t(`${a.id}: 進める／待つが葉と同じ`, l.push === a.push, { arm: a.push, leaf: l.push });
  const leafAix = new Set(aixOf([...l.moves, ...(l.alt ?? [])]));
  t(`${a.id}: 一手の AIX が葉の手にある`, a.step.aix.every((x) => leafAix.has(x)), { aix: a.step.aix, leaf: [...leafAix] });
  if (!a.step.aix.length) t(`${a.id}: AIX の無い腕は待つで、葉に待つ締めの返信がある`, a.push === "待つ" && l.moves.some((m) => m.kind === "reply" && WAIT_CLOSES.has(m.close)));
  t(`${a.id}: 葉から作戦の表の合流に着く`, strategyPathToJoin(a.leaf) != null);
}
{
  const vs = ROUTE_NODES.viewing_scheduled.arms ?? [];
  const def = vs.find((a) => a.default);
  const timed = vs.find((a) => a.trigger === "time");
  t("内覧予定: 既定の腕の葉の次の手に時刻の腕の葉（待つ→当日のご挨拶）", !!def && !!timed && (strategyLeaf(def.leaf)?.next ?? []).includes(timed.leaf), { def: def?.leaf, timed: timed?.leaf });
}

// ── 3. 選び方（番の腕だけ・分かれ道が開いている番は使わない） ──
t("内覧予定: 合図の無い番は答えて待つ", routeArmOf({ node: "viewing_scheduled" })?.id === "vs_wait_answer");
t("内覧予定: どの発言の型でも時刻の腕を番への返しに選ばない", ROUTE_TYPES.length > 10 && ROUTE_TYPES.every((rt) => routeArmOf({ node: "viewing_scheduled" }, { routeType: rt })?.trigger === "turn"));
t("内覧予定: 段取りの後のお礼・着いた・遅れるも答えて待つ", (["ack_after_viewing_setup", "arrived", "late"] as RouteType[]).every((rt) => routeArmOf({ node: "viewing_scheduled" }, { routeType: rt })?.id === "vs_wait_answer"));
t("内覧後: 申込の意思の番は申込のご案内", routeArmOf({ node: "viewed" }, { routeType: "apply_intent" })?.id === "vd_apply");
t("内覧後: ほかの番は答えて待つ", ROUTE_TYPES.filter((rt) => rt !== "apply_intent").every((rt) => routeArmOf({ node: "viewed" }, { routeType: rt })?.id === "vd_wait_answer") && routeArmOf({ node: "viewed" }, { routeType: null })?.id === "vd_wait_answer");
t("分かれ道が開いている番は腕を使わない（分かれ道の一手が強い）", routeArmOf({ node: "viewed", branch: "viewing_lapsed" }, { routeType: "apply_intent" }) === null);
t("腕の無い駅・駅の無い番は null", routeArmOf({ node: "estimate" }) === null && routeArmOf({ node: null }) === null);
t("時刻の腕: 内覧予定は当日のご挨拶だけ・内覧後と駅なしは無い", routeTimedArmsOf("viewing_scheduled").map((a) => a.id).join() === "vs_day_greet" && routeTimedArmsOf("viewed").length === 0 && routeTimedArmsOf(null).length === 0);

// ── 4. ブレインの材料は変わらない（段2＝腕は読まない・next は今のまま） ──
{
  t("内覧予定の next は今のまま（当日のご挨拶）", ROUTE_NODES.viewing_scheduled.next.label === "当日のご挨拶で確実にご来場頂く" && ROUTE_NODES.viewing_scheduled.next.aix.join() === "greeting_viewing");
  t("内覧後の next は今のまま（申込へ！）", ROUTE_NODES.viewed.next.label === "気に入ったお部屋はお申込みでお部屋を抑える" && ROUTE_NODES.viewed.next.aix.join() === "application_push");
  const root = process.cwd();
  const src = readFileSync(join(root, "app", "lib", "apply-route-map.ts"), "utf8").replace(/\r\n/g, "\n");
  const body = src.slice(src.indexOf("export function buildApplyRouteBrainText"), src.indexOf("export function withLapsedViewing"));
  t("buildApplyRouteBrainText は腕を読まない", body.length > 200 && !/\barms\b|routeArmOf|RouteArm/.test(body), body.length);
  const core = readFileSync(join(root, "app", "lib", "brain-core.ts"), "utf8");
  t("brain-core は腕を読まない（段3 で既定 off のスイッチの後ろにつなぐ）", core.length > 10000 && !/routeArmOf|routeTimedArmsOf|\.arms\b/.test(core));

  const ENV_KEYS = ["APPLY_ROUTE_NO_VIEWING_PATH", "APPLY_ROUTE_PATH_LINE"] as const;
  const prev = ENV_KEYS.map((k) => process.env[k]);
  const texts = (): string[] => MAIN_ROUTE.map((node) => buildApplyRouteBrainText({ node, branch: null, next: ROUTE_NODES[node].next, wayBack: null, aim: ROUTE_NODES[node].aim, evidence: [] }));
  for (const on of [false, true]) {
    for (const k of ENV_KEYS) { if (on) process.env[k] = "on"; else delete process.env[k]; }
    const withA = texts();
    const saved = new Map<RouteNodeId, RouteNode["arms"]>();
    for (const n of Object.values(ROUTE_NODES)) { saved.set(n.id, n.arms); delete (n as { arms?: unknown }).arms; }
    const withoutA = texts();
    for (const n of Object.values(ROUTE_NODES)) { const a = saved.get(n.id); if (a) (n as { arms?: unknown }).arms = a; }
    t(`腕を外した地図と材料の文が1バイトも同じ（全部の駅・スイッチ ${on ? "on" : "off"}）`, withA.length === MAIN_ROUTE.length && JSON.stringify(withA) === JSON.stringify(withoutA));
    const armOnly = allArms.filter(({ node, a }) => a.step.label !== node.next.label);
    t(`材料の文に腕だけの文が入らない（スイッチ ${on ? "on" : "off"}）`, armOnly.length >= 2 && armOnly.every(({ a }) => !withA.some((x) => x.includes(a.step.label))), armOnly.map(({ a }) => a.id));
  }
  ENV_KEYS.forEach((k, i) => { if (prev[i] === undefined) delete process.env[k]; else process.env[k] = prev[i]; });
  t("腕を元に戻した", validateRouteArms().length === 0 && (ROUTE_NODES.viewed.arms?.length ?? 0) >= 2 && (ROUTE_NODES.viewing_scheduled.arms?.length ?? 0) >= 2);
}

// ── 5. 悪い地図を止める自己点検 ──
{
  const clone = (): Record<string, RouteNode> => JSON.parse(JSON.stringify(ROUTE_NODES));
  const armsOf = (m: Record<string, RouteNode>, id: string) => m[id].arms as RouteArm[];
  const bad = (name: string, edit: (m: Record<string, RouteNode>) => void, want: RegExp) => {
    const m = clone();
    edit(m);
    const errs = validateRouteArms(m);
    t(`自己点検: ${name}`, errs.some((e) => want.test(e)), errs);
  };
  t("自己点検: 写しの地図はそのままなら空", validateRouteArms(clone()).length === 0, validateRouteArms(clone()));
  bad("既定が2本", (m) => { const a = armsOf(m, "viewed")[1]; a.default = true; delete a.cond; }, /既定の腕は1本（今 2）/);
  bad("既定が無い", (m) => { delete armsOf(m, "viewed")[0].default; }, /既定の腕は1本（今 0）/);
  bad("既定に条件", (m) => { armsOf(m, "viewed")[0].cond = { turnTypes: ["other_question"] }; }, /既定の腕は番への返し/);
  bad("既定が時刻の腕", (m) => { armsOf(m, "viewing_scheduled")[0].trigger = "time"; }, /既定の腕は番への返し/);
  bad("番の腕に発言の型の条件が無い", (m) => { delete armsOf(m, "viewed")[1].cond; }, /発言の型の条件が要る/);
  bad("時刻の腕に時刻の条件が無い", (m) => { delete armsOf(m, "viewing_scheduled")[1].cond; }, /時刻の腕は時刻の条件だけ/);
  bad("時刻の腕に発言の型", (m) => { armsOf(m, "viewing_scheduled")[1].cond = { timed: "viewing_day", turnTypes: ["arrived"] }; }, /時刻の腕は時刻の条件だけ/);
  bad("番の腕に時刻の条件", (m) => { armsOf(m, "viewed")[1].cond = { turnTypes: ["apply_intent"], timed: "viewing_day" }; }, /番の腕に時刻の条件/);
  bad("待つ腕に申込へ！", (m) => { armsOf(m, "viewed")[0].step = { label: "申込へ", aix: ["application_push"] }; }, /待つ腕に誘いの AIX/);
  bad("待つ腕に内覧日調整", (m) => { armsOf(m, "viewing_scheduled")[0].step = { label: "内覧へ", aix: ["viewing_invite"] }; }, /待つ腕に誘いの AIX/);
  bad("腕の先が駅より前（戻る）", (m) => { armsOf(m, "viewed")[0].to = "proposing"; }, /駅より前/);
  bad("腕の先が申込準備を飛ばす", (m) => { armsOf(m, "viewed")[1].to = "applying"; }, /申込準備を飛ばす/);
  bad("腕の先が地図に無い駅", (m) => { (armsOf(m, "viewed")[1] as { to: string }).to = "nowhere"; }, /本線の駅でない/);
  bad("腕の id が重なる", (m) => { armsOf(m, "viewed")[1].id = armsOf(m, "viewing_scheduled")[0].id; }, /が重なる/);
  bad("本線の外の駅に腕", (m) => { m.won.arms = clone().viewed.arms; }, /申込準備までの駅だけ/);
  bad("葉 id の形でない", (m) => { armsOf(m, "viewed")[1].leaf = "VA-after"; }, /葉 id の形でない/);
  bad("本線が切れて申込準備に着かない", (m) => { m.viewed.nextNode = null; }, /申込準備に着かない/);
  bad("同じ発言の型が2本の腕に重なる", (m) => { const xs = armsOf(m, "viewed"); xs.push({ ...xs[1], id: "vd_apply_twice" }); }, /2本の腕に重なる/);
  bad("trigger の値が違う", (m) => { (armsOf(m, "viewed")[1] as { trigger: string }).trigger = "push"; }, /trigger は turn か time/);
  bad("push の値が違う", (m) => { (armsOf(m, "viewed")[1] as { push: string }).push = "急ぐ"; }, /push は 進める か 待つ/);
  bad("一手の文が空", (m) => { armsOf(m, "viewed")[1].step = { label: "", aix: ["application_push"] }; }, /一手の文が空/);
}

console.log(`route-arms: ${ok} ok / ${ng} ng`);
if (ng) process.exit(1);
