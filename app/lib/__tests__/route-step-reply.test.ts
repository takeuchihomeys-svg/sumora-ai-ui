// npx tsx app/lib/__tests__/route-step-reply.test.ts
// 2026-12-29 作業員W2（台帳 #2055・統括役 12/29 12時台「駅の next に返信の手も持たせ、正本を 1つにする・当てはめの P1 の塊と判断書の地図の声はその正本を読む・
//   試験は構造で見る（分かれ道の手が返信も持つ・読み手が同じ物を読む）・変異も付ける」）:
//   ① 語がそろう（地図の返信の手＝作戦の表・当てはめの輪の返信の型）② 地図の自己点検（よい地図は空・悪い地図を止める）③ 2段の一手の形
//   ④ 次の石の道具は地図から作る ⑤ 読み手（判断書・手の一致・受け持ち表・当てはめの P1 の塊）が同じ正本を読む ⑥ ブレインの材料は1字も変わらない ⑦ 版
import assert from "node:assert/strict";
import {
  MAIN_ROUTE, PROMISE_FULFIL_AIX, ROUTE_BRANCHES, ROUTE_NODES, ROUTE_REPLY_MOVES, ROUTE_TWO_STEP_LABEL_RE, applyRouteBrainTextIfEnabled, buildApplyRouteBrainText, intakeRouteLine,
  routeStepAt, routeStepMovesOf, routeStepOfRecord, validateRouteSteps, type ApplyRouteLocation, type RouteBranch, type RouteNode, type RouteNodeId, type RouteStep,
} from "../apply-route-map";
import { STONE_TOOLS } from "../route-next-stone";
import { REPLY_CLOSES } from "../strategy-table";
import { replyCloseKindOf } from "../reply-direction";
import { conductorDecisionDigest, conductorDecisionOf, decisionMapHitOf } from "../conductor-decision";
import { decisionHandOf } from "../conductor-decision-hand";
import { decisionSourceUsed } from "../conductor-ownership";
import { REPLY_KINDS, mapBlockOf } from "../../../scripts/lib/fit-loop";
import { routeAgreement } from "../../../scripts/lib/route-progress";
import { MAP_STEP_VERSION_RE, currentMapStepVersion, currentMapVersion, mapStepVersionOf, mapStepVocabOf, mapVersionOf, mapVocabOf } from "../../../scripts/lib/route-map-version";

let pass = 0, fail = 0;
function t(name: string, fn: () => void) { try { fn(); pass++; console.log(`  ✓ ${name}`); } catch (e) { fail++; console.log(`  ✗ ${name}: ${e instanceof Error ? e.message.slice(0, 400) : String(e)}`); } }
const sortS = (xs: readonly string[]) => [...xs].sort();
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
/** 写しの一手の欄を書き換える・外す（悪い地図を作る） */
const setStep = (st: RouteStep, k: "reply" | "afterPromise", v?: string[]) => { const o = st as unknown as Record<string, unknown>; if (v === undefined) delete o[k]; else o[k] = v; };
/** 正本の一手を全部（駅は id・分かれ道は 分:id） */
const allSteps = (): Array<[string, RouteStep, { node: string | null; branch: string | null }]> => [
  ...Object.entries(ROUTE_NODES).map(([k, n]) => [k, n.next, { node: k, branch: null }] as [string, RouteStep, { node: string | null; branch: string | null }]),
  ...Object.entries(ROUTE_BRANCHES).map(([k, b]) => [`分:${k}`, b.next, { node: "proposing", branch: k }] as [string, RouteStep, { node: string | null; branch: string | null }]),
];
const TWO = ["hearing", "分:apply_check_first", "分:brought_property", "分:competing_estimate", "分:condition_change", "分:negotiation", "分:screening_concern"];
/** 前の読み（返信の手の欄が無かった時の地図の声）: AIX の並び・空なら返信 */
const oldMoves = (st: RouteStep) => (st.aix.length ? st.aix.map((k) => `aix:${k}`) : ["reply"]);

console.log("■ ① 語がそろう");
t("地図の返信の手の語＝作戦の表の返信の締め（REPLY_CLOSES）＝当てはめの輪の返信の型（REPLY_KINDS）", () => {
  assert.deepEqual(sortS(ROUTE_REPLY_MOVES), sortS(REPLY_CLOSES));
  assert.deepEqual(sortS(ROUTE_REPLY_MOVES), sortS(REPLY_KINDS));
  for (const s of ["物件ピックアップさせて頂きます！", "ご内覧のご案内させて頂きます", "ご都合のよろしいお日にちございますか", "ご検討頂けますと幸いです", "承知致しました"]) {
    assert.ok((ROUTE_REPLY_MOVES as readonly string[]).includes(replyCloseKindOf(s)), `返信の締めの型 ${replyCloseKindOf(s)} が地図の語にある`);
  }
});

console.log("■ ② 地図の自己点検");
t("今の地図は点検が空", () => assert.deepEqual(validateRouteSteps(), []));
const bad = (f: (n: Record<string, RouteNode>, b: Record<string, RouteBranch>) => void) => { const n = clone(ROUTE_NODES) as Record<string, RouteNode>; const b = clone(ROUTE_BRANCHES) as Record<string, RouteBranch>; f(n, b); return validateRouteSteps(n, b, MAIN_ROUTE); };
t("悪い地図を止める: 語の外の返信の手・重なる返信の手", () => {
  assert.ok(bad((n) => { setStep(n.pickup.next, "reply", ["promise", "call_me"]); }).some((x) => /pickup: 返信の手 call_me が語の外/.test(x)));
  assert.ok(bad((n) => { setStep(n.pickup.next, "reply", ["promise", "promise"]); }).some((x) => /pickup: 返信の手が重なる/.test(x)));
});
t("悪い地図を止める: 2段目の AIX が aix の外・約束を果たす種類でない・2段なのに約束が無い", () => {
  assert.ok(bad((n) => { setStep(n.hearing.next, "afterPromise", ["estimate_sheet"]); }).some((x) => /hearing: 2段目の AIX estimate_sheet が aix の外/.test(x)));
  assert.ok(bad((n) => { n.viewed.next = { ...n.viewed.next, label: "申込の約束→お申込みのご案内", afterPromise: ["application_push"], reply: ["promise"] }; }).some((x) => /viewed: 2段目の AIX application_push が約束を果たす種類でない/.test(x)));
  assert.ok(bad((_, b) => { setStep(b.negotiation.next, "reply", ["answer"]); }).some((x) => /分:negotiation: 2段なのに返信の手に約束が無い/.test(x)));
});
t("悪い地図を止める: 文が2段を書くのに欄が無い／文が2段でないのに欄がある（文と欄の食い違い）", () => {
  assert.ok(bad((n) => { setStep(n.hearing.next, "afterPromise"); }).some((x) => /hearing: 文の2段/.test(x)));
  assert.ok(bad((_, b) => { setStep(b.competing_estimate.next, "afterPromise"); }).some((x) => /分:competing_estimate: 文の2段/.test(x)));
  assert.ok(bad((n) => { setStep(n.pickup.next, "afterPromise", ["property_send"]); }).some((x) => /pickup: 文の2段/.test(x)));
});
t("悪い地図を止める: 本線の申込準備の手前の駅に返信の手が無い（申込準備から先は書かなくてよい）", () => {
  assert.ok(bad((n) => { setStep(n.estimate.next, "reply"); }).some((x) => /estimate: 本線の駅に返信の手が書いていない/.test(x)));
  assert.deepEqual(bad((n) => { setStep(n.apply_prep.next, "reply"); }), []);
});

console.log("■ ③ 2段の一手（分かれ道の手が返信も持つ）");
t("2段の一手は文が2段を書く7つだけ・どれも返信の手に約束・2段目は aix の中で約束を果たす種類", () => {
  const two = allSteps().filter(([, st]) => routeStepMovesOf(st)!.two).map(([k]) => k).sort();
  assert.deepEqual(two, TWO);
  assert.deepEqual(allSteps().filter(([, st]) => ROUTE_TWO_STEP_LABEL_RE.test(st.label)).map(([k]) => k).sort(), TWO);
  for (const [k, st] of allSteps()) {
    if (!TWO.includes(k)) continue;
    assert.ok(st.reply?.includes("promise"), `${k} は返信の手に約束`);
    assert.ok((st.afterPromise ?? []).length && (st.afterPromise ?? []).every((a) => st.aix.includes(a) && PROMISE_FULFIL_AIX.includes(a)), `${k} の2段目`);
  }
});
t("手に読む: 2段はこの番の手の先頭が返信（約束）・後の手が2段目の AIX・2段でない AIX は今の手に残る（審査の相談の 保証会社について）", () => {
  assert.deepEqual(routeStepMovesOf(ROUTE_NODES.hearing.next), { now: ["reply"], later: ["aix:property_send"], two: true, reply: ["promise"] });
  assert.deepEqual(routeStepMovesOf(ROUTE_BRANCHES.screening_concern.next), { now: ["reply", "aix:guarantor_info"], later: ["aix:property_check_result"], two: true, reply: ["promise"] });
  for (const [k, st] of allSteps()) {
    const mv = routeStepMovesOf(st)!;
    if (mv.two) assert.deepEqual(sortS([...mv.now, ...mv.later]), sortS(["reply", ...oldMoves(st).filter((m) => m !== "reply")]), `${k}: 2段は返信＋前の AIX`);
    else assert.deepEqual([mv.now, mv.later], [oldMoves(st), []], `${k}: 2段でない一手は前の読みのまま`);
  }
  assert.equal(routeStepMovesOf(null), null);
  assert.deepEqual(routeStepMovesOf({ aix: ["property_send"], afterPromise: ["property_send"] })!.two, false, "返信の手が無ければ2段にしない");
  assert.deepEqual(routeStepMovesOf({ aix: ["property_send"], reply: ["promise"], afterPromise: ["estimate_sheet"] })!.two, false, "2段目が aix の外なら2段にしない");
});

console.log("■ ④ 次の石の道具は地図から");
t("STONE_TOOLS の返信の手は地図の駅の返信の手と同じ物・地図の次の AIX は全部道具にある・60日の番の AIX の並びは前のまま", () => {
  for (const [id, tl] of Object.entries(STONE_TOOLS)) {
    const st = ROUTE_NODES[id as RouteNodeId].next;
    assert.deepEqual(tl!.reply, [...(st.reply ?? [])], `${id} の返信の手`);
    assert.ok(st.aix.every((a) => tl!.aix.includes(a)), `${id} の地図の AIX`);
  }
  assert.deepEqual(STONE_TOOLS.hearing!.aix, ["property_recommendation", "property_send"]);
  assert.deepEqual(STONE_TOOLS.proposing!.aix, ["estimate_sheet", "property_check_result", "property_recommendation"], "提案中は地図の おすすめ が足りていなかった");
  assert.deepEqual(Object.keys(STONE_TOOLS), ["inquiry", "hearing", "pickup", "proposing", "interested", "estimate", "viewing_arrange", "viewing_scheduled", "viewed"]);
});
t("地図の一致（route-progress）の約束の数えは地図の PROMISE_FULFIL_AIX を読む", () => {
  for (const k of PROMISE_FULFIL_AIX) assert.equal(routeAgreement({ next: { label: "x", aix: [k] }, branch: null }, "reply:promise"), "promise_match", k);
  assert.notEqual(routeAgreement({ next: { label: "x", aix: ["viewing_invite"] }, branch: null }, "reply:promise"), "promise_match");
});

console.log("■ ⑤ 読み手が同じ正本を読む");
const recOf = (st: RouteStep, at: { node: string | null; branch: string | null }) => ({ node: at.node, branch: at.branch, next: st.label.slice(0, 40), next_aix: st.aix.slice(0, 3), substate: null });
const metaOf = (ar: unknown, pick: string) => ({ action: pick === "reply" ? "" : pick.slice(4), reply_mode: pick === "reply" ? "auto_reply" : "aix", source: "brain", apply_route: ar, priorities: [] });
t("正本を引く: 記録の文と AIX が正本と同じ時だけ・分かれ道は分かれ道の一手・ほかは null（今まで通りの読み）", () => {
  for (const [k, st, at] of allSteps()) assert.equal(routeStepOfRecord(recOf(st, at)), st, k);
  const h = ROUTE_NODES.hearing.next;
  assert.equal(routeStepOfRecord({ node: "hearing", branch: null, next: "条件を聞く", next_aix: h.aix }), null, "選び直しの一手（文が違う）");
  assert.equal(routeStepOfRecord({ node: "hearing", branch: null, next: h.label.slice(0, 40), next_aix: ["estimate_sheet"] }), null, "AIX が違う");
  assert.equal(routeStepOfRecord({ node: "hearing", branch: null, next_aix: h.aix }), null, "文の無い記録");
  assert.equal(routeStepOfRecord({ node: "hearing", branch: "no_such", next: h.label.slice(0, 40), next_aix: h.aix }), null, "知らない分かれ道は駅に戻さない");
  for (const bad of ["constructor", "__proto__", "toString"]) assert.equal(routeStepAt({ node: bad, branch: null, aix: [] }), null, bad);
  assert.equal(routeStepAt({ node: "hearing", branch: null, aix: h.aix }), h, "表（文なし・AIX は全部）");
  assert.equal(routeStepAt({ node: "hearing", branch: null }), null, "AIX の並びが無ければ引かない");
});
t("判断書の地図の声＝正本の手（2段は返信も地図の手）・選び直しの一手は前の読みのまま", () => {
  for (const [k, st, at] of allSteps()) {
    const mv = routeStepMovesOf(st)!;
    for (const pick of ["reply", ...st.aix.map((a) => `aix:${a}`)]) {
      const d = conductorDecisionOf(metaOf(recOf(st, at), pick), { turnText: "", atMs: Date.parse("2026-12-29T04:00:00Z") })!;
      const fromMap = d.cands.filter((c) => c.from.includes("map")).map((c) => c.m);
      assert.ok(fromMap.every((m) => [...mv.now, ...mv.later].includes(m)), `${k}: 地図の出所の候補は正本の手だけ`);
      assert.equal(d.pick.map, [...mv.now, ...mv.later].includes(pick), `${k} ${pick}: 選んだ手が地図と合うか`);
      assert.deepEqual(d.by.mapThen ?? [], mv.later.map((m) => m.slice(4)), `${k}: mapThen`);
      const dg = conductorDecisionDigest(d)! as { sg?: Record<string, string> };
      assert.equal(dg.sg?.mt ?? "", mv.later.map((m) => m.slice(4)).join("+"), `${k}: 短い形 mt`);
      // 手の一致の地図の出所・受け持ち表の decision_map も同じ読み
      const hand = decisionHandOf(dg, pick)!;
      assert.equal(hand.src.map, [...mv.now, ...mv.later].includes(pick), `${k} ${pick}: 手の一致の地図の出所`);
      assert.equal(decisionMapHitOf(dg.sg, pick), [...mv.now, ...mv.later].includes(pick), `${k} ${pick}: decisionMapHitOf`);
      const own = decisionSourceUsed({ cdv: dg, aix: pick === "reply" ? "" : pick.slice(4) }, "m");
      assert.equal(own, [...mv.now, ...mv.later].includes(pick), `${k} ${pick}: 受け持ち表の decision_map`);
    }
  }
  const refined = conductorDecisionOf(metaOf({ node: "hearing", branch: null, next: "条件を聞く", next_aix: ["property_send"] }, "reply"), { turnText: "" })!;
  assert.equal(refined.pick.map, false, "正本と違う一手は前の読み（AIX の並びだけ）");
  assert.equal(refined.by.mapThen, undefined);
  assert.equal((conductorDecisionDigest(refined) as { sg?: Record<string, string> }).sg?.mt, undefined);
});
t("当てはめの P1 の塊: 2段の一手だけ「先に返信で約束→揃ってから AIX」・ほかの一手は前の1行のまま（1字も同じ）", () => {
  const oldLine = (nx: string[]) => mapBlockOf({ station: "zz", branch: null, mapNext: nx }).split("\n")[2];
  for (const [k, st, at] of allSteps()) {
    const b = mapBlockOf({ station: at.branch ? "proposing" : at.node, branch: at.branch, mapNext: st.aix, stationName: null, branchName: null, scene: null, signal: [] });
    const line = b.split("\n")[2];
    const mv = routeStepMovesOf(st)!;
    if (mv.two) {
      assert.ok(line.startsWith("地図が勧める次の手（2段・先に返信）: まず返信で約束する（返信の型 promise）→ "), `${k}: ${line}`);
      for (const m of mv.later) assert.ok(line.includes(`（${m.slice(4)}）で約束を果たす`), `${k}: 2段目 ${m}`);
      for (const m of mv.now.filter((x) => x !== "reply")) assert.ok(line.includes(`この番にそのまま送れる AIX: `) && line.includes(`（${m.slice(4)}）`), `${k}: 今送れる ${m}`);
    } else assert.equal(line, oldLine(st.aix), `${k}: 前の1行のまま`);
  }
  assert.equal(mapBlockOf({ station: "hearing", branch: null, mapNext: ["estimate_sheet"] }).split("\n")[2], oldLine(["estimate_sheet"]), "表の AIX が正本と違う（古い表）は前の1行");
});

console.log("■ ⑥ ブレインの材料は1字も変わらない（返信の手と2段の欄は材料に出ない）");
/** 正本の reply・afterPromise を外して f を回し、元に戻す（材料の関数が新しい欄を読まない事を見る） */
function withoutStepFields<T>(f: () => T): T {
  const saved: Array<[RouteStep, RouteStep["reply"], RouteStep["afterPromise"]]> = [];
  for (const [, st] of allSteps()) { saved.push([st, st.reply, st.afterPromise]); delete st.reply; delete st.afterPromise; }
  try { return f(); } finally { for (const [st, r, a] of saved) { if (r !== undefined) st.reply = r; if (a !== undefined) st.afterPromise = a; } }
}
const locOf = (st: RouteStep, at: { node: string | null; branch: string | null }): ApplyRouteLocation => ({ node: (at.branch ? "proposing" : at.node) as RouteNodeId, branch: (at.branch ?? null) as ApplyRouteLocation["branch"], next: st, wayBack: at.branch ? ROUTE_BRANCHES[at.branch as keyof typeof ROUTE_BRANCHES].wayBack : null, aim: [], evidence: [] });
t("地図の材料の文（buildApplyRouteBrainText・道筋の1行の時も）と入口の1行（intakeRouteLine）が欄の有無で同じ", () => {
  const run = () => {
    const out: string[] = [];
    for (const path of ["", "on"]) {
      const prev = process.env.APPLY_ROUTE_PATH_LINE;
      if (path) process.env.APPLY_ROUTE_PATH_LINE = path; else delete process.env.APPLY_ROUTE_PATH_LINE;
      try { for (const [, st, at] of allSteps()) out.push(buildApplyRouteBrainText(locOf(st, at))); } finally { if (prev === undefined) delete process.env.APPLY_ROUTE_PATH_LINE; else process.env.APPLY_ROUTE_PATH_LINE = prev; }
    }
    for (const id of MAIN_ROUTE) out.push(intakeRouteLine(id));
    const sig = [{ stage: "searching" as const }, { stage: "first" as const, routeType: "condition_feedback" as const }, { stage: "proposing" as const, routeType: "brought_property" as const }, { stage: "viewed" as const }];
    for (const s of sig) out.push(applyRouteBrainTextIfEnabled({ ...s, nowMs: Date.parse("2026-12-29T04:00:00Z") }, {}).text);
    return out;
  };
  const withF = run();
  const without = withoutStepFields(run);
  assert.equal(withF.length, without.length);
  for (let i = 0; i < withF.length; i++) assert.equal(withF[i], without[i], `材料 ${i}`);
  assert.ok(withF.some((x) => x.includes("約束の返信→物件ピックアップした")), "材料の文は label のまま（2段の言葉は前から文にある）");
  assert.ok(!withF.some((x) => /afterPromise|invite_estimate|ask_schedule/.test(x)), "欄の名前・返信の手の語は材料に出ない");
});

console.log("■ ⑦ 版");
t("地図の版は返信の手と2段で変わらない（表を分けない）・一手の指紋 s＋8桁は変わる・書いていない地図は空の指紋", () => {
  const strip = <X extends { next: RouteStep }>(o: Record<string, X>) => Object.fromEntries(Object.entries(clone(o)).map(([k, x]) => { const n = { ...x.next }; delete n.reply; delete n.afterPromise; return [k, { ...x, next: n }]; })) as Record<string, X>;
  assert.equal(currentMapVersion(), mapVersionOf(mapVocabOf(strip(ROUTE_NODES), strip(ROUTE_BRANCHES), MAIN_ROUTE)));
  const s0 = currentMapStepVersion();
  assert.match(s0, MAP_STEP_VERSION_RE);
  const n = clone(ROUTE_NODES) as Record<string, RouteNode>;
  setStep(n.pickup.next, "reply", ["promise"]);
  assert.notEqual(mapStepVersionOf(mapStepVocabOf(n, ROUTE_BRANCHES)), s0, "返信の手が変われば指紋が変わる");
  const b = clone(ROUTE_BRANCHES) as Record<string, RouteBranch>;
  setStep(b.negotiation.next, "afterPromise");
  assert.notEqual(mapStepVersionOf(mapStepVocabOf(ROUTE_NODES, b)), s0, "2段が変われば指紋が変わる");
  assert.notEqual(mapStepVersionOf(mapStepVocabOf(strip(ROUTE_NODES), strip(ROUTE_BRANCHES))), s0, "書いていない地図とは別の指紋");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
