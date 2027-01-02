// 2027-01-02 W2（#2297・親 #2296・統括役 01/02 11時台）: 本物の外れの晩で消えた問を次の晩の組み方の先頭へ持ち越す
// 実行: npx tsx scripts/lib/__tests__/realmiss-carry.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CARRY_AGAIN_NIGHTS, CARRY_MAT_MISS_WHY, CARRY_NET_STOP_WHY, CARRY_STAGE_DIFF_WHY, CARRY_SWITCH, CARRY_UNCOMPARABLE_MOVE, carryLine, carryOf, carryOn, lostWhyOf, type CarryPair, type CarryRec } from "../realmiss-carry";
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

console.log(`realmiss-carry ok ${n}`);
