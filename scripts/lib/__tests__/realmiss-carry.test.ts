// 2027-01-02 W2（#2297・親 #2296・統括役 01/02 11時台）: 本物の外れの晩で消えた問を次の晩の組み方の先頭へ持ち越す
// 実行: npx tsx scripts/lib/__tests__/realmiss-carry.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CARRY_AGAIN_NIGHTS, CARRY_MAT_MISS_WHY, CARRY_NET_STOP_WHY, CARRY_STAGE_DIFF_WHY, CARRY_SWITCH, CARRY_UNCOMPARABLE_MOVE, carryLine, carryOf, carryOn, carryOutcomeLines, carryOutcomeOf, lostWhyOf, type CarryPair, type CarryRec } from "../realmiss-carry";
import { MAT_MISS_WHY, NET_STOP_WHY, STAGE_DIFF_WHY, uncomparableOf } from "../realmiss-compare";
import { PLAN_FIT_SWITCH, planFitOn, planLines, planNight, type NightPlan, type PlanProblem } from "../realmiss-plan";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };
const U = CARRY_UNCOMPARABLE_MOVE;
const R = { pass: 1, n: 1 }; // 結果の行がある組（中身は見ない）

// ─── 訳の字は比べの正本（realmiss-compare）と同じ ───
t("訳の字: 段の違い・材料・網の頭が realmiss-compare と同じ", CARRY_STAGE_DIFF_WHY === STAGE_DIFF_WHY && CARRY_MAT_MISS_WHY === MAT_MISS_WHY && CARRY_NET_STOP_WHY === NET_STOP_WHY);

// ─── 前の晩の比べ（作りの例・本文なし） ───
const pairs: CarryPair[] = [
  { id: "q1", move: U, why: `${MAT_MISS_WHY}（main だけ）`, main: R, on: R },
  { id: "q2", move: "同じ", main: R, on: R },
  { id: "q3", move: U, why: `${STAGE_DIFF_WHY}（main は下書きなし・全部 on は下書きの文）`, main: R, on: R },
  { id: "q4", move: U, why: `${NET_STOP_WHY}（両方・止まった回 1）`, main: R, on: R },
  { id: "q5", move: U, main: R, on: null },
  { id: "q6", move: U, main: R, on: R },
  { id: "q7", move: U, main: null, on: null }, // 次の晩へ回した（組み方に入っていない）
  { id: "q8", move: U, main: R, on: null },
];
const planned = ["q1", "q2", "q3", "q4", "q5", "q6", "q8", "q9"]; // q9 は組み方に入ったが比べに無い
const tonight = new Set(["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9"]);
const c1 = carryOf({ night: "2027-01-01", planned, pairs, tonight, capIds: { on: new Set(["q8"]) } });
t("持ち越しが入る: 比べられなかった問（材料・網・結果なし・数えられる回なし・上限・比べに無い）", c1.ids.join() === "q1,q4,q5,q6,q8,q9");
t("段の違いは入らない（わざと比べない・数だけ残す）", !c1.ids.includes("q3") && c1.stageSkipped === 1);
t("比べた問は入らない", !c1.ids.includes("q2"));
t("組み方に入っていない問（次の晩へ回した外れ・守り）は入らない＝一回りが拾う", !c1.ids.includes("q7"));
t("問ごとの訳", c1.whyOf.q1 === "材料" && c1.whyOf.q4 === "網" && c1.whyOf.q5 === "結果なし" && c1.whyOf.q6 === "数えられる回なし" && c1.whyOf.q8 === "上限" && c1.whyOf.q9 === "結果なし");
t("訳ごとの数", c1.byWhy.材料 === 1 && c1.byWhy.網 === 1 && c1.byWhy.結果なし === 2 && c1.byWhy.数えられる回なし === 1 && c1.byWhy.上限 === 1 && !c1.whole);
t("1晩目は続けて消えた印なし", c1.again.length === 0 && Object.values(c1.streak).every((x) => x === 1));
t("上限は結果の行が無い組だけ（q5 は全部 on に行が無いが上限の回に無い＝結果なし）", lostWhyOf(pairs[4], { on: new Set(["q8"]) }) === "結果なし" && lostWhyOf({ id: "q8", move: U, main: R, on: R }, { on: new Set(["q8"]) }) === "数えられる回なし");

// uncomparableOf（realmiss-uncomparable.json の ids の元）と同じ問から段の違いを除いた物＝持ち越し（組み方に入った問の中で）
const uPairs = pairs.map((p) => ({ id: p.id, move: (p.move ?? "同じ") as "比べられない" | "同じ", why: p.why ?? undefined, main: (p.main ?? null) as never, on: (p.on ?? null) as never }));
const u = uncomparableOf({ pairs: uPairs });
const inPlan = new Set(planned);
t("realmiss-uncomparable の ids（段の違いを除く・組み方に入った問）と同じ", u.ids.filter((id) => inPlan.has(id) && id !== "q3").join() === c1.ids.filter((id) => id !== "q9").join() && u.stage === c1.stageSkipped);

// ─── 今夜の表に無い問 ───
const c2 = carryOf({ night: "2027-01-01", planned, pairs, tonight: new Set(["q1", "q4"]) });
t("今夜の表に無い問は持ち越さない（数だけ残す）", c2.ids.join() === "q1,q4" && c2.notInTable.join() === "q5,q6,q8,q9");

// ─── 止めた晩・列から外した晩は候補を丸ごと ───
const c3 = carryOf({ night: "2027-01-01", planned, pairs: null, wholeWhy: "比べのファイルが無い・係の印 stacked", tonight });
t("止めた晩の丸ごと持ち越し: 組み方の全部（比べていない）", c3.whole && c3.ids.join() === planned.join() && Object.values(c3.whyOf).every((w) => w === "止めた晩") && c3.byWhy.止めた晩 === planned.length && c3.stageSkipped === 0);
t("止めた晩の1行", (carryLine(c3) ?? "").includes("丸ごと") && (carryLine(c3) ?? "").includes("係の印 stacked"));

// ─── 比べのファイルが無く realmiss-uncomparable.json（同じ組の名）だけある晩: ids で読む（訳なし・段の違いは数だけ） ───
const c3u = carryOf({ night: "2027-01-01", planned, pairs: null, uncomparable: { ids: u.ids, stage: u.stage }, tonight });
t("uncomparable の ids で読む: 組み方に入った比べられない問・訳なし・丸ごとにしない", c3u.source === "uncomparable" && !c3u.whole && c3u.ids.join() === u.ids.filter((id) => inPlan.has(id)).join() && Object.values(c3u.whyOf).every((w) => w === "訳なし") && !c3u.ids.includes("q2"));
t("uncomparable で読んだ晩は段の違いを分けられない＝数と ⚠ を出す", c3u.stageUnknown === 1 && (carryLine(c3u) ?? "").includes("段の違い 1問を分けられない") && c1.source === "compare" && c3.source === "whole");

// ─── 2晩続けて消えた問の印・3晩目も積む（訳ごとの数を残す） ───
const c4 = carryOf({ night: "2027-01-02", planned: ["q1", "q4", "q2"], pairs: [{ id: "q1", move: U, why: `${MAT_MISS_WHY}（両方）`, main: R, on: R }, { id: "q4", move: "同じ", main: R, on: R }, { id: "q2", move: U, main: R, on: null }], prev: c1, tonight });
t("2晩続けての印: 前の晩に持ち越して入れた問がまた消えた", c4.again.join() === "q1" && c4.streak.q1 === CARRY_AGAIN_NIGHTS && c4.streak.q2 === 1 && c4.againByWhy.材料 === 1);
t("前の晩に持ち越して比べられた問は印なし・持ち越さない", !c4.ids.includes("q4"));
const c5 = carryOf({ night: "2027-01-03", planned: ["q1"], pairs: [{ id: "q1", move: U, main: R, on: null }], prev: c4, tonight });
t("3晩目も積む・続けた晩の数と訳（今の晩の訳）を残す", c5.ids.join() === "q1" && c5.streak.q1 === 3 && c5.againByWhy.結果なし === 1 && (carryLine(c5) ?? "").includes("一番長い 3晩"));
t("前の版の組み方（carry の無いファイル）は1晩目から", carryOf({ night: "2027-01-02", planned: ["q1"], pairs: [{ id: "q1", move: U, main: R, on: null }], prev: null, tonight }).streak.q1 === 1);

// ─── 組み方（planNight）: 先頭に入る・上限で削られない ───
const P = (id: string, part: PlanProblem["part"], scene: string, draft = false, extra: Partial<PlanProblem> = {}): PlanProblem => ({ id, part, scene, draft, why: "b", ...extra });
const problems: PlanProblem[] = [
  P("m1", "miss", "s1"), P("m2", "miss", "s2"), P("m3", "miss", "s1"),
  P("a1", "added", "足す:x"), P("a2", "added", "足す:y"),
  ...Array.from({ length: 6 }, (_, i) => P(`g${i + 1}`, "guard", i < 3 ? "A" : "B")),
];
const reps = { miss: 1, added: 1, guard: 1 };
const lastMiss = new Map([["m1", "2026-12-31"], ["m2", "2026-12-31"], ["m3", "2026-12-31"]]);
const carryRec = (ids: string[]): CarryRec => carryOf({ night: "2027-01-01", planned: ids, pairs: null, tonight: new Set(problems.map((p) => p.id)) });
// 上限がきつい晩（回す外れと守りが削られる）
const tight = { problems, capUsd: 0.2, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" };
const noCarry = planNight(tight);
const withCarry = planNight({ ...tight, carry: carryRec(["g6", "m3"]) });
t("前提: 持ち越しが無いと上限で g6 と m3 は次の晩へ（壊す試しの土台）", noCarry.guards.deferred.some((d) => d.id === "g6") && (noCarry.missRot?.deferred ?? []).some((d) => d.id === "m3"));
t("上限で削られない: 持ち越しの守り・外れは流す", withCarry.parts.guard.includes("g6") && withCarry.parts.miss.includes("m3") && !withCarry.guards.deferred.some((d) => d.id === "g6") && !(withCarry.missRot?.deferred ?? []).some((d) => d.id === "m3"));
t("先頭に入る: 外れの部・守りの部の頭", withCarry.parts.miss[0] === "m3" && withCarry.parts.guard[0] === "g6");
t("組み方の控え: 持ち越しの部ごとの id と外れの先に流す物", withCarry.carry?.byPart.guard.join() === "g6" && withCarry.carry?.byPart.miss.join() === "m3" && withCarry.missRot?.first.carried?.join() === "m3");
t("組み方の1行に持ち越し", planLines(withCarry).some((l) => l.includes("持ち越し（#2297）")));
// 持ち越しだけで上限を超える時も削らない（注を出す）
const over = planNight({ ...tight, capUsd: 0.02, carry: carryRec(["g1", "g2", "g3", "g4"]) });
t("fitCap なし（今まで通り）: 持ち越しだけで上限を超えても削らない・注を出す", ["g1", "g2", "g3", "g4"].every((id) => over.parts.guard.includes(id)) && !!over.over && over.over.includes("持ち越し 4問"));
// --defer-added の晩も持ち越しの足した問題は流す
const da = planNight({ ...tight, capUsd: 10, deferAdded: true, carry: carryRec(["a2"]) });
t("--defer-added の晩も持ち越しの足した問題は流す（次の晩へ回さない）", da.parts.added.join() === "a2" && !(da.addedDeferred ?? []).some((d) => d.id === "a2") && (da.addedDeferred ?? []).some((d) => d.id === "a1"));
// 持ち越しが無い・空の時は今まで通り
const same = (a: NightPlan, b: NightPlan) => JSON.stringify({ ...a, carry: undefined, missRot: { ...a.missRot, first: { ...a.missRot?.first, carried: undefined } } }) === JSON.stringify({ ...b, carry: undefined, missRot: { ...b.missRot, first: { ...b.missRot?.first, carried: undefined } } });
t("持ち越しが null・空は今まで通り", same(planNight({ ...tight, carry: null }), noCarry) && same(planNight({ ...tight, carry: carryRec([]) }), noCarry));
// どの問も1つの置き場（今夜の部・次の晩へ）に1回だけ
const placed = (p: NightPlan) => [...p.parts.miss, ...p.parts.added, ...p.parts.guard, ...(p.addedDeferred ?? []).map((d) => d.id), ...p.guards.deferred.map((d) => d.id), ...(p.missRot?.deferred ?? []).map((d) => d.id)];
t("持ち越しても問は1回だけ置かれる", [withCarry, over, da].every((p) => { const xs = placed(p); return xs.length === problems.length && new Set(xs).size === problems.length; }));

// ─── スイッチ ───
t("止める: EXAM_REALMISS_CARRY=off", CARRY_SWITCH === "EXAM_REALMISS_CARRY" && !carryOn({ EXAM_REALMISS_CARRY: "off" }) && carryOn({}) && carryOn({ EXAM_REALMISS_CARRY: "on" }));

// ─── つなぎ（realmiss-table-run が組み方を作る所で持ち越しを渡す）と壊す試し ───
const wired = (src: string) =>
  src.includes("const carry = carryFromPrev(before, new Set(problems.map((x) => x.id)));") &&
  src.includes("planNight({ problems, carry, ") &&
  src.includes("prev: prev.carry ?? null") &&
  src.includes("readJson<{ pairs?: CarryPair[] }>(compareFile(labels.on))") &&
  src.includes("pairs: cmp?.pairs?.length ? cmp.pairs : null") &&
  src.includes("uncomparable: unc?.on === labels.on && Array.isArray(unc.ids)") &&
  src.includes("if (!carryOn()) return null;");
const run = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8").replace(/\r\n/g, "\n");
t("つなぎ: 組み方を作る所で前の晩の比べから持ち越しを作り planNight に渡す", wired(run));
t("壊す試し: 持ち越しを渡さないと落ちる", !wired(run.replace("planNight({ problems, carry, ", "planNight({ problems, ")));
t("壊す試し: 前の晩の持ち越し（続けた晩の数）を読まないと落ちる", !wired(run.replace("prev: prev.carry ?? null", "prev: null")));
t("壊す試し: 比べが無い晩を丸ごとにしないと落ちる", !wired(run.replace("pairs: cmp?.pairs?.length ? cmp.pairs : null", "pairs: cmp?.pairs ?? []")));
t("壊す試し: 別の晩の realmiss-uncomparable.json を読むと落ちる（組の名を見ない）", !wired(run.replace("uncomparable: unc?.on === labels.on && Array.isArray(unc.ids)", "uncomparable: Array.isArray(unc?.ids)")));
t("壊す試し（組み方）: 持ち越しを外すと上限で削られる", !planNight(tight).parts.guard.includes("g6"));
const earlier = run.slice(run.indexOf("function earlierPlans("), run.indexOf("function earlierPlans(") + 260);
t("前の組み方の読みに carry と足した問題の部がある", earlier.includes("carry?: CarryRec") && earlier.includes("added?: string[]"));

// ─── 2027-01-02 W2（#2298 ③・統括役 12時台）: 組み方は上限を越えない（持ち越し（古い晩から）→その晩の新しい問の順に詰め、入らない問は次の晩の持ち越しへ） ───
const placedFit = (p: NightPlan) => [...placed(p), ...(p.capDeferred ?? []).map((x) => x.id)];
const oneCap = (p: NightPlan) => p.perGroupCapUsd;
// 持ち越し: g1（2晩続けて消えた）・m3・a2（1晩）。その晩の新しい問: m1・m2（まだ外れの部に入っていない）・a1
const fitCarry: CarryRec = { ...carryRec(["m3", "a2", "g1"]), streak: { m3: 1, a2: 1, g1: 2 } };
const fitIn = { problems, capUsd: 0.2, groups: 2, reps, lastMissIncluded: new Map([["m3", "2026-12-31"]]), night: "2027-01-02", carry: fitCarry };
const fitOff = planNight(fitIn);
const fit = planNight({ ...fitIn, fitCap: true });
t("前提（壊す試しの土台）: fitCap なしは上限を越える（over の注）", fitOff.est.usdPerGroup > oneCap(fitOff) + 1e-9 && !!fitOff.over);
t("越えない: 組み方の見込みは1組の上限の内・over なし", fit.est.usdPerGroup <= oneCap(fit) + 1e-9 && fit.over === null);
t("順: 持ち越し（続けて消えた晩の多い g1 が先）→その晩の新しい問。入らないのは後ろから", (() => { const inRun = new Set([...fit.parts.miss, ...fit.parts.added, ...fit.parts.guard]); const d = (fit.capDeferred ?? []).map((x) => x.id); return inRun.has("g1") && inRun.has("m3") && d.length > 0 && d.every((id) => !inRun.has(id)) && (fit.capDeferred ?? []).some((x) => !x.carried); })());
t("入らない問は捨てない（どの問も1回だけ置かれる・上限で次の晩へ）", (() => { const xs = placedFit(fit); return xs.length === problems.length && new Set(xs).size === problems.length; })());
t("組み方の1行に上限で次の晩へ", planLines(fit).some((l) => l.includes("上限に入らない") && l.includes("次の晩の持ち越しへ")));
// 次の晩: 入らなかった問は持ち越しに入る（訳「上限で次の晩へ」）・前の晩に持ち越して入らなかった問は2晩続けての印
const capIds = (fit.capDeferred ?? []).map((x) => x.id);
const next = carryOf({ night: "2027-01-02", planned: [...fit.parts.miss, ...fit.parts.added, ...fit.parts.guard], pairs: [...fit.parts.miss, ...fit.parts.added, ...fit.parts.guard].map((id) => ({ id, move: "同じ", main: R, on: R })), capDeferred: capIds, prev: fit.carry ?? null, tonight: new Set(problems.map((p) => p.id)) });
t("入らない問が次の晩の持ち越しに入る（訳は上限で次の晩へ）", capIds.length > 0 && capIds.every((id) => next.ids.includes(id) && next.whyOf[id] === "上限で次の晩へ") && (next.byWhy["上限で次の晩へ"] ?? 0) === capIds.length);
const carriedDeferred = (fit.capDeferred ?? []).filter((x) => x.carried).map((x) => x.id);
const freshDeferred = (fit.capDeferred ?? []).filter((x) => !x.carried).map((x) => x.id);
t("2晩続けての印: 持ち越して入らなかった問は続けた晩の数が増える・新しい問は1晩目", carriedDeferred.every((id) => next.streak[id] >= 2 && next.again.includes(id)) && freshDeferred.every((id) => next.streak[id] === 1));
// 丸ごとの晩（比べていない）でも、上限で次の晩へ回した問は持ち越す
const wholeNext = carryOf({ night: "2027-01-02", planned: ["m1"], pairs: null, capDeferred: ["a1"], tonight: new Set(problems.map((p) => p.id)) });
t("丸ごとの晩も上限で次の晩へ回した問を持ち越す", wholeNext.ids.join() === "m1,a1" && wholeNext.whyOf.a1 === "上限で次の晩へ" && wholeNext.whyOf.m1 === "止めた晩");
// 持ち越しが無い晩も、その晩の新しい問を上限に入る分だけ（今夜の 115問の形＝丸ごとの持ち越しが上限より多い）
const big = planNight({ problems, capUsd: 0.2, groups: 2, reps, night: "2027-01-02", carry: carryRec(problems.map((p) => p.id)), fitCap: true });
t("今夜の形: 丸ごとの持ち越しが上限より多い時も入る分だけ・残りは次の晩へ", big.est.usdPerGroup <= oneCap(big) + 1e-9 && (big.capDeferred ?? []).length > 0 && (big.capDeferred ?? []).every((x) => x.carried) && new Set(placedFit(big)).size === problems.length);
const none = planNight({ problems, capUsd: 0.2, groups: 2, reps, night: "2027-01-02", lastMissIncluded: new Map(), fitCap: true });
t("持ち越しの無い晩: 先に流す新しい外れ・足した問題も上限の内に詰める", none.est.usdPerGroup <= oneCap(none) + 1e-9 && none.over === null && new Set(placedFit(none)).size === problems.length);
t("収まる晩は fitCap でも今まで通り（入らない問 0）", (() => { const a = planNight({ ...tight, capUsd: 10 }), b = planNight({ ...tight, capUsd: 10, fitCap: true }); return (b.capDeferred ?? []).length === 0 && a.parts.miss.join() === b.parts.miss.join() && a.parts.guard.join() === b.parts.guard.join() && a.parts.added.join() === b.parts.added.join(); })());
t("スイッチ: EXAM_REALMISS_PLAN_FIT=off で今まで通り", PLAN_FIT_SWITCH === "EXAM_REALMISS_PLAN_FIT" && planFitOn({}) && !planFitOn({ EXAM_REALMISS_PLAN_FIT: "off" }));
const wiredFit = (src: string) => src.includes("planNight({ problems, carry, fitCap: planFitOn(), capUsd: a.capUsd,") && src.includes("capDeferred: (prev.capDeferred ?? []).map((x) => x.id)");
t("つなぎ: 係の組み方は fitCap を付け、前の晩の上限で次の晩へ回した問を持ち越しに渡す", wiredFit(run));
t("壊す試し: fitCap を外すと落ちる", !wiredFit(run.replace("planNight({ problems, carry, fitCap: planFitOn(), capUsd: a.capUsd,", "planNight({ problems, carry, capUsd: a.capUsd,")));
t("壊す試し: 上限で次の晩へ回した問を渡さないと落ちる", !wiredFit(run.replace("capDeferred: (prev.capDeferred ?? []).map((x) => x.id)", "capDeferred: []")));
t("壊す試し（持ち越し）: 上限で次の晩へ回した問を読まないと持ち越しに入らない", !carryOf({ night: "2027-01-02", planned: [], pairs: [], tonight: new Set(problems.map((p) => p.id)) }).ids.length);

// ─── 2027-01-02 W2（#2297・統括役 01/02 12時台）: 持ち越しの結果（持ち越した問のうち今夜比べた数・訳ごと・今夜も消えた問の id と訳） ───
{
  // 前の晩（01/01）: q1 材料・q4 網・q5 結果なし・q6 数えられる回なし・q8 上限・q9 結果なし を持ち越した（q4 は 12/31 からの2晩目）
  const prevPairs: CarryPair[] = [
    { id: "q1", move: U, why: `${MAT_MISS_WHY}（main だけ）`, main: R, on: R },
    { id: "q4", move: U, why: `${NET_STOP_WHY}（両方）`, main: R, on: R },
    { id: "q5", move: U, main: R, on: null },
    { id: "q6", move: U, main: R, on: R },
    { id: "q8", move: U, main: R, on: null },
  ];
  const all = new Set(["q1", "q2", "q4", "q5", "q6", "q8", "q9"]);
  const cIn = carryOf({ night: "2027-01-01", planned: ["q1", "q4", "q5", "q6", "q8", "q9"], pairs: prevPairs, tonight: all, capIds: { on: new Set(["q8"]) }, prev: { ids: ["q4"], streak: { q4: 1 } } });
  t("持ち越しの結果の前提: 前の晩の持ち越しの訳と続けた晩", cIn.ids.join() === "q1,q4,q5,q6,q8,q9" && cIn.whyOf.q8 === "上限" && cIn.streak.q4 === 2 && cIn.streak.q1 === 1);
  // 今夜（01/02）: q1 比べた・q4 また網・q5 段の違い・q6 比べた（動き）・q8 は組み方の上限で次の晩へ・q9 は流していない（capDeferred に無い）
  const tonightPlanned = ["q1", "q2", "q4", "q5", "q6"];
  const tonightPairs: CarryPair[] = [
    { id: "q1", move: "同じ", main: R, on: R },
    { id: "q2", move: "良くなった", main: R, on: R },
    { id: "q4", move: U, why: `${NET_STOP_WHY}（両方）`, main: R, on: R },
    { id: "q5", move: U, why: `${STAGE_DIFF_WHY}（main は下書きなし）`, main: R, on: R },
    { id: "q6", move: "悪くなった", main: R, on: R },
  ];
  const o = carryOutcomeOf({ carry: cIn, planned: tonightPlanned, pairs: tonightPairs, capDeferred: ["q8"] })!;
  t("持ち越しの結果: 持ち越した 6・流した 4・比べた 2・段の違い 1・流していない 2", o.n === 6 && o.ran === 4 && o.compared === 2 && o.stage === 1 && o.notRun === 2 && o.from === "2027-01-01");
  t("持ち越しの結果: 前の晩の訳ごとの 比べた/持ち越した", JSON.stringify(o.byWhy) === JSON.stringify({ 材料: { n: 1, compared: 1 }, 網: { n: 1, compared: 0 }, 結果なし: { n: 2, compared: 0 }, 数えられる回なし: { n: 1, compared: 1 }, 上限: { n: 1, compared: 0 } }));
  t("持ち越しの結果: 今夜も消えた問の今夜の訳（上限で次の晩へは capDeferred・capDeferred に無い流していない問は結果なし＝隠さない）", JSON.stringify(o.lostByWhy) === JSON.stringify({ 網: 1, 上限で次の晩へ: 1, 結果なし: 1 }));
  t("持ち越しの結果: 続けて消えた問は id・前の晩の訳・今夜の訳・晩数（多い順・同じ晩数は持ち越しの順）", JSON.stringify(o.again) === JSON.stringify([{ id: "q4", prevWhy: "網", why: "網", nights: 3 }, { id: "q8", prevWhy: "上限", why: "上限で次の晩へ", nights: 2 }, { id: "q9", prevWhy: "結果なし", why: "結果なし", nights: 2 }]));
  // 次の晩の持ち越しと同じ数え（続けた晩・持ち越す問）＝朝の1行と次の晩の組み方が食い違わない
  const cNext = carryOf({ night: "2027-01-02", planned: tonightPlanned, pairs: tonightPairs, tonight: all, prev: cIn, capDeferred: ["q8"] });
  //   q9（持ち越したのに組み方に無く capDeferred にも無い）は planNight では起きない形（持ち越しは各部の先頭か capDeferred＝上の「入る分だけ・残りは次の晩へ」の試験）。結果の側は「結果なし」で見せ、次の晩の持ち越しは組み方の問だけ読む
  const againRun = o.again.filter((a) => a.id !== "q9");
  t("持ち越しの結果と次の晩の持ち越しが同じ問・同じ晩数（段の違いは次も持ち越さない）", cNext.ids.filter((id) => cIn.ids.includes(id)).sort().join() === againRun.map((a) => a.id).sort().join() && againRun.every((a) => cNext.streak[a.id] === a.nights) && !cNext.ids.includes("q5") && againRun.length === 2);
  const ls = carryOutcomeLines(o);
  t("持ち越しの結果の字: 頭の1行", ls.length === 2 && ls[0] === "持ち越しの結果（#2297）: 前の晩 01/01 から持ち越した 6問（今夜流した 4・流していない 2）のうち比べた 2（前の晩の訳ごとに 比べた/持ち越した: 材料 1/1・網 0/1・上限 0/1・結果なし 0/2・数えられる回なし 1/1）・段の違い 1（わざと比べない）・今夜も消えた 3（網 1・上限で次の晩へ 1・結果なし 1）");
  t("持ち越しの結果の字: 続けて消えた問の id の1行", ls[1] === `⚠ ${CARRY_AGAIN_NIGHTS}晩以上続けて消えた 3問（一番長い 3晩）: q4（網→網・3晩）、q8（上限→上限で次の晩へ・2晩）、q9（結果なし→結果なし・2晩）`);
  t("持ち越しの結果の字: k を越えた id はファイルへ", carryOutcomeLines(o, 1)[1].endsWith("q4（網→網・3晩） ほか 2（比べのファイルの carryOutcome.again）"));
  t("持ち越しの結果: 持ち越しの無い晩（前の版・off）は null・字も無い", carryOutcomeOf({ carry: null, planned: [], pairs: [] }) === null && carryOutcomeLines(null).length === 0);
  const z = carryOutcomeOf({ carry: { from: "2027-01-01", ids: [], whyOf: {}, streak: {} }, planned: tonightPlanned, pairs: tonightPairs })!;
  t("持ち越しの結果: 持ち越し 0 も 0 を見せる", z.n === 0 && carryOutcomeLines(z).length === 1 && carryOutcomeLines(z)[0].includes("持ち越した 0問（今夜流した 0）のうち比べた 0（前の晩の訳ごとに 比べた/持ち越した: 0）・今夜も消えた 0"));
  t("持ち越しの結果: 今夜の上限の回で結果の行が無い問は「上限」（次の晩の持ち越しと同じ lostWhyOf）", carryOutcomeOf({ carry: cIn, planned: ["q1"], pairs: [{ id: "q1", move: U, main: R, on: null }], capIds: { on: new Set(["q1"]) } })!.again.find((x) => x.id === "q1")?.why === "上限");
  // 壊す試し: capDeferred を渡さないと上限で次の晩へ回した問が「結果なし」に数わる（訳が変わる）
  t("壊す試し: capDeferred を渡さないと上限の訳が消える", carryOutcomeOf({ carry: cIn, planned: tonightPlanned, pairs: tonightPairs })!.lostByWhy["上限で次の晩へ"] === undefined);
  // つなぎ（置き所）: 比べの口で表の全部を比べた時に数え、1行を出し、比べのファイルと晩の控えに残す・上限は持ち越しと同じ口（capIdsOfLabel）
  const cap = run.slice(run.indexOf("function compareAndPrint("), run.indexOf("\n}\n", run.indexOf("function compareAndPrint(")));
  const wiredOut = (src: string) => src.includes("if (!only) {") && src.includes("carryOut = carryOutcomeOf({ carry: plan?.carry ?? null, planned: ran.size ? [...ran] : table.map((t) => t.id), pairs: rep.pairs, capIds: { main: capIdsOfLabel(mainLabel), on: capIdsOfLabel(onLabel) }, capDeferred: (plan?.capDeferred ?? []).map((x) => x.id) })")
    && src.includes("for (const l of carryOutcomeLines(carryOut)) console.log(") && src.includes("...(carryOut ? { carryOutcome: carryOut } : {})") && src.includes("nstd, lostRec, nightCarryOf(carryOut))")
    && src.indexOf("carryOut = carryOutcomeOf(") < src.indexOf("writeFileSync(compareFile(onLabel)") && src.indexOf("writeFileSync(compareFile(onLabel)") < src.indexOf("nightCarryOf(carryOut)");
  t("つなぎ: 比べの口が持ち越しの結果を数えて1行・比べのファイル・晩の控えに残す", wiredOut(cap));
  t("壊す試し: 今夜の capDeferred を渡さないと落ちる", !wiredOut(cap.replace("capDeferred: (plan?.capDeferred ?? []).map((x) => x.id) })", "capDeferred: [] })")));
  t("壊す試し: 比べのファイルに残さないと落ちる", !wiredOut(cap.replace("...(carryOut ? { carryOutcome: carryOut } : {})", "")));
  t("つなぎ: 上限の問は持ち越しと持ち越しの結果で同じ口（capIdsOfLabel）", /capIds: \{ main: capIdsOfLabel\(labels\.main\), on: capIdsOfLabel\(labels\.on\) \}/.test(run) && /\nfunction capIdsOfLabel\(label: string\): Set<string> \{/.test(run) && !/const capIdsOf = /.test(run));
}

console.log(`realmiss-carry ok ${n}`);
