// app/lib/__tests__/brain-route-answer.test.ts — 判断する道の答えの欄（#2003 L2 の4段目・純関数・作り文だけ・お客様の文なし）
// 実行: npx tsx app/lib/__tests__/brain-route-answer.test.ts
// 2026-12-31 4時台 作業員W1（統括役 12/30 21時台の決め）: 形が違う・番号が候補の外・札が6つの外は null／to が当てはまらない道は null と印／頼んでいない番は meta も1字も同じ
import assert from "node:assert/strict";
import {
  BRAIN_ROUTE_ANSWER_FIELD, BRAIN_ROUTE_ASK_HEAD, BRAIN_ROUTE_FIT_CLASH_MARK, BRAIN_ROUTE_FIT_VIAS_EVIDENCE, BRAIN_ROUTE_FIT_WHY, BRAIN_ROUTE_FIT_WHY_JA,
  brainRouteAnswerDigestOf, brainRouteAnswerFieldOf, brainRouteAnswerOf, brainRouteAnswerRead, brainRouteFitViasEvidenceOf, brainRouteFitViasListOf, brainRouteFitViasOf,
  withBrainRouteAsk,
} from "../brain-route-answer";

let pass = 0;
const t = (name: string, fn: () => void) => { fn(); pass++; console.log(`ok - ${name}`); };

const V5 = ["proposing", "estimate", "viewing_arrange", "interested", "applying"];
const road = (n: unknown, fit: unknown, why: unknown) => ({ n, fit, why });
const ok5 = (to: unknown = 3) => ({ roads: [road(1, "yes", "words"), road(2, "no", "facts"), road(3, "yes", "mood"), road(4, "no", "numbers"), road(5, "no", "other")], to });

t("名前と札（6つ・迷う時の順・words と mood を書き分ける）", () => {
  assert.equal(BRAIN_ROUTE_ANSWER_FIELD, "route_fit");
  assert.deepEqual([...BRAIN_ROUTE_FIT_WHY], ["words", "facts", "timing", "mood", "numbers", "other"], "統括役 12/30 21時台の6つと順");
  assert.equal(BRAIN_ROUTE_FIT_CLASH_MARK, "brain_route_fit_clash", "印の名（統括役の決め・夜の数えが読む）");
  assert.equal(BRAIN_ROUTE_FIT_VIAS_EVIDENCE, "判断する道の駅:");
  assert.match(BRAIN_ROUTE_FIT_WHY_JA.words, /頼み・問い・断り/);
  assert.match(BRAIN_ROUTE_FIT_WHY_JA.mood, /温度感・押し引き・気持ち/);
  assert.deepEqual(Object.keys(BRAIN_ROUTE_FIT_WHY_JA), [...BRAIN_ROUTE_FIT_WHY], "意味は札と同じ順で全部");
});

t("駅の id の並び（rfc）: 形が違う・空・9本より多いは []・根拠は落とした形を読まない", () => {
  assert.deepEqual(brainRouteFitViasListOf("proposing,end:lost,applying"), ["proposing", "end:lost", "applying"]);
  for (const bad of ["", "Proposing", "a,,b", "a b", "物件", "a,b,c,d,e,f,g,h,i,j", null, undefined, 3, ["a"]]) assert.deepEqual(brainRouteFitViasListOf(bad), [], `形が違う: ${String(bad)}`);
  assert.equal(brainRouteFitViasListOf("a,b,c,d,e,f,g,h,i").length, 9, "9本までは読む");
  const ve = brainRouteFitViasEvidenceOf(V5);
  assert.equal(ve, "判断する道の駅:proposing,estimate,viewing_arrange,interested,applying");
  assert.equal(brainRouteFitViasOf(["判断する道:5:1:0:2", ve, "木の節の読み:c:1"]), V5.join(","));
  assert.equal(brainRouteFitViasOf([`足した行を落とした:${ve}`]), null, "落とした形の根拠は読まない（そもそも落とした番は根拠を足さない）");
  assert.equal(brainRouteFitViasOf(["判断する道:5:1:0:2"]), null);
  assert.equal(brainRouteFitViasOf([`${BRAIN_ROUTE_FIT_VIAS_EVIDENCE}Bad`]), null);
  assert.equal(brainRouteFitViasOf(null), null);
});

t("頼みの文: 本数・札と意味・迷う時の順・欄の形・決めるのはブレイン", () => {
  const a = brainRouteAnswerFieldOf(5);
  assert.ok(a.startsWith(BRAIN_ROUTE_ASK_HEAD), a.slice(0, 30));
  assert.ok(a.includes("「判断する道」①〜⑤の5本") && a.includes("（5本全部・1本に札1つ）"), "本数");
  assert.ok(a.includes(`"route_fit": {"roads": [{"n": 道の番号（①＝1）, "fit": "yes|no", "why": "words|facts|timing|mood|numbers|other"}`), "欄の形");
  assert.ok(a.includes(`"to": この番の一手で向かう道の番号（fit が yes の道から1つ・まだどれにも向かわない番は 0）`), "to");
  const at = BRAIN_ROUTE_FIT_WHY.map((w) => a.indexOf(`${w}＝${BRAIN_ROUTE_FIT_WHY_JA[w]}`));
  assert.ok(at.every((x) => x > 0) && at.every((x, i) => i === 0 || x > at[i - 1]), "札の意味を迷う時の順に全部");
  assert.ok(a.includes("上の地図の行（決定論の位置）") && a.endsWith("数は材料で、どの道で進めるかはあなたが決める。"), "どの段か・決めるのはブレイン（P0 9eb6aa9c）");
  assert.ok(a.length < 460, `長さ ${a.length}`);
  assert.ok(brainRouteAnswerFieldOf(1).includes("「判断する道」①の1本を") && brainRouteAnswerFieldOf(1).includes("（1本全部"), "1本の番");
  assert.ok(brainRouteAnswerFieldOf(3).includes("①〜③の3本"));
  assert.ok(!a.includes("\n"), "1行");
});

t("頼みを付ける: 根拠がある番だけ・無い番は同じ物（off と1字も同じ）", () => {
  type L = { node: string; evidence: string[]; ask?: string };
  const loc: L = { node: "pickup", evidence: ["判断する道:3:1:0:0"] };
  assert.equal(withBrainRouteAsk(loc), loc, "根拠「判断する道の駅:」が無い＝同じ物");
  assert.equal(withBrainRouteAsk({ ...loc, evidence: [`足した行を落とした:${brainRouteFitViasEvidenceOf(V5)}`] }).ask, undefined, "落とした形は付けない");
  const on: L = { ...loc, evidence: [...loc.evidence, brainRouteFitViasEvidenceOf(["proposing", "estimate", "viewing_arrange"])] };
  const w = withBrainRouteAsk(on);
  assert.deepEqual(w, { ...on, ask: brainRouteAnswerFieldOf(3) }, "頼みだけを足す（ほかは同じ）");
  assert.equal(on.evidence.length, 2, "渡した物は変えない");
});

t("答えを読む: 正しい形（番号は数・数の字・丸数字・並びは番号の順に直す・駅に戻す・大小文字と空白は許す）", () => {
  const r = brainRouteAnswerRead({ roads: [road("②", "No", " facts "), road(5, "no", "other"), road("1", "YES", "words"), road(4, "no", "numbers"), road(3, "yes", "Mood")], to: "3" }, V5)!;
  assert.deepEqual(r.answer.roads.map((x) => [x.n, x.via, x.fit, x.why]), [[1, "proposing", "yes", "words"], [2, "estimate", "no", "facts"], [3, "viewing_arrange", "yes", "mood"], [4, "interested", "no", "numbers"], [5, "applying", "no", "other"]]);
  assert.deepEqual([r.answer.to, r.clash], [3, false]);
  assert.deepEqual([brainRouteAnswerRead(ok5(0), V5)!.answer.to, brainRouteAnswerRead(ok5(0), V5)!.clash], [0, false], "0＝まだどれにも向かわない");
  assert.deepEqual([brainRouteAnswerRead(ok5(1), V5)!.answer.to], [1]);
  const one = brainRouteAnswerRead({ roads: [road(1, "no", "timing")], to: 0 }, ["hearing"])!;
  assert.deepEqual(one.answer, { roads: [{ n: 1, via: "hearing", fit: "no", why: "timing" }], to: 0 }, "1本の番");
});

t("to が当てはまらない道（fit no）を指す番は to を null にして clash", () => {
  const r = brainRouteAnswerRead(ok5(2), V5)!;
  assert.deepEqual([r.answer.to, r.clash, r.answer.roads.length], [null, true, 5], "道の答えは残す");
});

t("形が違う答えは null（本数・番号・fit・札・to・入れ物）", () => {
  const base = ok5();
  const cases: Array<[string, unknown]> = [
    ["null", null], ["配列", [base]], ["文字", "route"], ["roads が無い", { to: 1 }], ["roads が物", { roads: {}, to: 1 }],
    ["4本（本数が違う）", { roads: base.roads.slice(0, 4), to: 1 }], ["6本", { roads: [...base.roads, road(6, "no", "other")], to: 1 }],
    ["番号が重なる", { roads: [road(1, "yes", "words"), road(1, "no", "facts"), road(3, "yes", "mood"), road(4, "no", "numbers"), road(5, "no", "other")], to: 1 }],
    ["番号 0", { roads: [road(0, "yes", "words"), ...base.roads.slice(1)], to: 3 }], ["番号 6", { roads: [road(6, "yes", "words"), ...base.roads.slice(1)], to: 3 }],
    ["番号 1.5", { roads: [road(1.5, "yes", "words"), ...base.roads.slice(1)], to: 3 }], ["番号が無い", { roads: [road(undefined, "yes", "words"), ...base.roads.slice(1)], to: 3 }],
    ["番号が字", { roads: [road("一", "yes", "words"), ...base.roads.slice(1)], to: 3 }],
    ["fit が maybe", { roads: [road(1, "maybe", "words"), ...base.roads.slice(1)], to: 3 }], ["fit が真偽", { roads: [road(1, true, "words"), ...base.roads.slice(1)], to: 3 }],
    ["札が6つの外", { roads: [road(1, "yes", "feeling"), ...base.roads.slice(1)], to: 3 }], ["札が無い", { roads: [road(1, "yes", undefined), ...base.roads.slice(1)], to: 3 }],
    ["札が2つ", { roads: [road(1, "yes", "words,mood"), ...base.roads.slice(1)], to: 3 }],
    ["道が null", { roads: [null, ...base.roads.slice(1)], to: 3 }],
    ["to が 6", ok5(6)], ["to が -1", ok5(-1)], ["to が字", ok5("三")], ["to が無い", { roads: base.roads }], ["to が null", ok5(null)], ["to が 2.5", ok5(2.5)],
  ];
  for (const [name, v] of cases) assert.equal(brainRouteAnswerRead(v, V5), null, name);
  assert.equal(brainRouteAnswerRead(base, []), null, "見せた道が無い");
});

t("meta の欄: 頼んでいない番は undefined（meta に何も足さない＝1字も同じ）・答えの無い番は null・印は clash の番だけ", () => {
  const P = { [BRAIN_ROUTE_ANSWER_FIELD]: ok5(3), action: "作り文" };
  for (const flow of [{}, null, undefined, { rfc: "" }, { rfc: "Bad" }, { il: "x" }]) {
    const m: Record<string, number> = {};
    assert.equal(brainRouteAnswerOf(P, flow, m), undefined, `頼んでいない番: ${JSON.stringify(flow)}`);
    assert.deepEqual(m, {}, "印も書かない");
  }
  const meta = { action: "作り文", reason: "作り文" };
  const m0: Record<string, number> = {};
  assert.equal(JSON.stringify({ ...meta, [BRAIN_ROUTE_ANSWER_FIELD]: brainRouteAnswerOf(P, {}, m0) }), JSON.stringify(meta), "頼んでいない番の meta は1字も同じ");
  const F = { rfc: V5.join(","), il: "x" };
  const m1: Record<string, number> = {};
  assert.deepEqual(brainRouteAnswerOf(P, F, m1), brainRouteAnswerRead(ok5(3), V5)!.answer);
  assert.deepEqual(m1, {}, "食い違いの無い番は印なし");
  for (const p of [{ action: "作り文" }, null, "x", { [BRAIN_ROUTE_ANSWER_FIELD]: { roads: [] , to: 0 } }]) {
    const m: Record<string, number> = {};
    assert.equal(brainRouteAnswerOf(p, F, m), null, `答えが無い・形が違う: ${JSON.stringify(p)}`);
    assert.deepEqual(m, {});
  }
  const m2: Record<string, number> = { brain_route_fit: 5 };
  const c = brainRouteAnswerOf({ [BRAIN_ROUTE_ANSWER_FIELD]: ok5(2) }, F, m2)!;
  assert.deepEqual([c.to, m2], [null, { brain_route_fit: 5, [BRAIN_ROUTE_FIT_CLASH_MARK]: 1 }], "clash: to は null・印 brain_route_fit_clash＝1 だけ足す");
});

t("digest の rfa: 当てはまる本数/見せた本数:向かう道（- まだ・! 食い違い）・形が違う答えは ?/本数・頼んでいない番は出さない", () => {
  const rfc = V5.join(",");
  assert.equal(brainRouteAnswerDigestOf(brainRouteAnswerRead(ok5(3), V5)!.answer, rfc), "2/5:3");
  assert.equal(brainRouteAnswerDigestOf(brainRouteAnswerRead(ok5(0), V5)!.answer, rfc), "2/5:-");
  assert.equal(brainRouteAnswerDigestOf(brainRouteAnswerRead(ok5(2), V5)!.answer, rfc), "2/5:!");
  assert.equal(brainRouteAnswerDigestOf(null, rfc), "?/5");
  assert.equal(brainRouteAnswerDigestOf(undefined, rfc), "?/5", "欄が無い（頼んだのに書かなかった）");
  assert.equal(brainRouteAnswerDigestOf({ roads: [], to: 0 }, rfc), "?/5");
  assert.equal(brainRouteAnswerDigestOf(brainRouteAnswerRead(ok5(3), V5)!.answer, undefined), null, "頼んでいない番");
  assert.equal(brainRouteAnswerDigestOf(null, "Bad"), null);
});

console.log(`brain-route-answer ok ${pass}`);
process.exitCode = 0;
