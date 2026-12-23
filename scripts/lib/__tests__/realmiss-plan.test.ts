// 2026-12-23 W2（統括役の頼み: 1晩の上限 $10 に収める・問題ごとの段・外れ→足した問題→守り・守りは場面ごとに同じ割合で減らし明晩に回す）
// 実行: npx tsx scripts/lib/__tests__/realmiss-plan.test.ts
import assert from "node:assert/strict";
import { interleaveByScene, largestRemainder, lastIncludedOf, PLAN_UNIT, planLines, planNight, stageWhyOf, type PlanProblem } from "../realmiss-plan";

let n = 0; const t = (name: string, ok: boolean) => { assert.ok(ok, name); n++; };

// ─── 問題ごとの段 ───
t("段: 本番の AI が約束・正解は返信・言ってはいけない道に約束 → draft（書き手の段で約束が足し引きされる）", stageWhyOf({ accept: ["返信"], mustNot: ["2段:pickup"] }, { ai: ["2段:pickup"], staff: ["返信"] }).draft);
t("段: 正解が AIX だけ（返信はどう書いても✕）→ brain", (() => { const w = stageWhyOf({ accept: ["AIX:condition_hearing"], mustNot: ["2段:pickup"] }, { ai: ["2段:pickup"] }); return !w.draft && w.why.includes("AIX が正解"); })());
t("段: AIX か返信かだけ（約束がどこにも無い）→ brain", (() => { const w = stageWhyOf({ accept: ["返信"], mustNot: ["AIX:物件"] }, { ai: ["AIX:物件"], staff: ["返信"] }); return !w.draft && w.why.includes("約束が問題に無い"); })());
t("段: 使い回した問題の正解が「返信」だけでも、本番の AI が約束した番は draft（q567 の形）", stageWhyOf({ accept: ["返信"], mustNot: ["なし", "AIX:property_send"] }, { ai: ["2段:pickup"], staff: ["返信"] }).draft);
t("段: 守りで本番の AI が AIX（果たす約束も正解）→ brain", (() => { const w = stageWhyOf({ accept: ["AIX:property_check_result", "2段:check"] }, { ai: ["AIX:property_check_result"] }); return !w.draft && w.why.includes("本番の AI は AIX"); })());
t("段: 守りで本番の AI もスタッフも約束 → draft（約束を消す直しの悪化が文でしか見えない）", stageWhyOf({ accept: ["2段:check"] }, { ai: ["2段:check"], staff: ["2段:check"] }).draft);
t("段: 表の外の問題（本番の道が分からない）で約束の種類で合否が変わる → draft（q667 の形）", stageWhyOf({ accept: ["2段:estimate", "返信"], mustNot: ["なし"] }, null).draft);
t("段: 言ってはいけない道が総称の 2段 → draft（q167 の形）", stageWhyOf({ accept: ["返信", "なし"], mustNot: ["2段"] }, null).draft);
t("段: 返信ならどの約束でも○ → brain（文で合否が変わらない）", (() => { const w = stageWhyOf({ accept: ["返信", "2段:check", "2段:pickup", "2段:estimate", "2段:photo"] }, { ai: ["2段:check"] }); return !w.draft && w.why.includes("文で合否が変わらない"); })());

// ─── 場面に割る・交互に並べる ───
t("最大剰余: 50問のうち25問＝同じ割合（端数は剰余→場面の大きい順）", (() => { const q = largestRemainder([{ scene: "a", n: 25 }, { scene: "b", n: 15 }, { scene: "c", n: 10 }], 25); return q.get("a") === 13 && q.get("b") === 7 && q.get("c") === 5; })());
t("最大剰余: 0問・全部", (() => { const z = largestRemainder([{ scene: "a", n: 3 }], 0); const f = largestRemainder([{ scene: "a", n: 3 }, { scene: "b", n: 2 }], 9); return z.get("a") === 0 && f.get("a") === 3 && f.get("b") === 2; })());
t("交互: 場面の多い順に1つずつ", interleaveByScene(new Map([["a", ["a1", "a2", "a3"]], ["b", ["b1"]], ["c", ["c1", "c2"]]])).join() === "a1,c1,b1,a2,c2,a3");

// ─── 1晩の組み方 ───
const P = (id: string, part: PlanProblem["part"], scene: string, draft: boolean): PlanProblem => ({ id, part, scene, draft, why: draft ? "d" : "b" });
const problems: PlanProblem[] = [
  P("m1", "miss", "s1", true), P("m2", "miss", "s2", false),
  P("a1", "added", "足す:x", true),
  ...Array.from({ length: 6 }, (_, i) => P(`g${i + 1}`, "guard", "A", i % 2 === 0)),
  ...Array.from({ length: 4 }, (_, i) => P(`h${i + 1}`, "guard", "B", false)),
];
const reps = { miss: 1, added: 1, guard: 1 };
const all = planNight({ problems, capUsd: 10, groups: 2, reps });
t("収まる時: 守りは全部・減らさない・順は 外れ→足した問題→守り（場面を交互）", all.guards.kept === 10 && all.guards.deferred.length === 0 && all.parts.miss.join() === "m1,m2" && all.parts.added.join() === "a1" && all.parts.guard.slice(0, 4).join() === "g1,h1,g2,h2");
t("見込み: ブレインと下書きの回・1組と合計", (() => { const e = all.est; const want = 2 * PLAN_UNIT.draft + PLAN_UNIT.brain + 3 * PLAN_UNIT.draft + 7 * PLAN_UNIT.brain; return e.draftRuns === 5 && e.brainRuns === 8 && Math.abs(e.usdPerGroup - want) < 1e-6 && Math.abs(e.usdTotal - 2 * want) < 1e-6; })());
t("下書きの問題だけ draftIds・回数は部ごと", all.draftIds.join() === "m1,a1,g1,g3,g5" && all.repsOf.m1 === 1 && Object.keys(all.repsOf).length === 13);
// 1組 $0.30: 外れ2＋足す1＝$0.12（0.045+0.03+0.045）→ 守りに $0.18
const cut = planNight({ problems, capUsd: 0.6, groups: 2, reps });
t("超える時: 守りを場面ごとに同じ割合で減らす・見込みは上限の内", cut.guards.kept < 10 && cut.est.usdPerGroup <= 0.3 + 1e-9 && cut.guards.byScene.every((s) => s.kept + s.deferred === s.total));
t("減らした守りは場面つきで記録・流す守りと重ならない", cut.guards.deferred.length === 10 - cut.guards.kept && cut.guards.deferred.every((d) => !cut.parts.guard.includes(d.id) && (d.scene === "A" || d.scene === "B")));
t("外れと足した問題は減らさない", cut.parts.miss.length === 2 && cut.parts.added.length === 1 && cut.over === null);
const over = planNight({ problems, capUsd: 0.1, groups: 2, reps });
t("外れと足した問題だけで超える: 守り0・注を出す（外れは落とさない）", over.guards.kept === 0 && over.parts.miss.length === 2 && !!over.over && over.over.includes("外れは減らさない"));
t("超える時の割り方: 場面 A 3/6・B 2/4（同じ50%）・減らしたのは g4,g5,g6,h3,h4", cut.guards.kept === 5 && cut.guards.deferred.map((d) => d.id).join() === "g4,g5,g6,h3,h4" && cut.guards.byScene.map((s) => `${s.scene}${s.kept}/${s.total}`).join() === "A3/6,B2/4");
const rot = planNight({ problems, capUsd: 0.6, groups: 2, reps, lastIncluded: lastIncludedOf([{ night: "2026-12-23", parts: { guard: cut.parts.guard } }]) });
t("次の夜: 今夜減らした守りがそのまま先に入る（場面の割合は同じ）", [...rot.parts.guard].sort().join() === "g4,g5,g6,h3,h4" && rot.guards.neverBefore === 5);
t("前の夜の記録: 新しい夜が勝つ", (() => { const m = lastIncludedOf([{ night: "2026-12-24", parts: { guard: ["g1"] } }, { night: "2026-12-23", parts: { guard: ["g1", "g2"] } }]); return m.get("g1") === "2026-12-24" && m.get("g2") === "2026-12-23"; })());
t("読む行: 部ごとの回・合計・減らした場面", (() => { const l = planLines(cut).join("\n"); return l.includes("外れ: 2問×1回") && l.includes("2組の合計") && l.includes("減らした守りの場面"); })());
// 減らさない守り（足す問題の名簿に有る表の守り＝q674・q677 の形）: 上限で守りを減らしても残り、足した問題の部で流す
const kp = problems.map((p) => (p.id === "g6" ? { ...p, keep: true } : p));
const keep = planNight({ problems: kp, capUsd: 0.6, groups: 2, reps });
t("減らさない守り: 減らしても残る・足した問題の部の後ろ・守りの数と減らした数に入れない", keep.parts.added.join() === "a1,g6" && !keep.parts.guard.includes("g6") && !keep.guards.deferred.some((d) => d.id === "g6") && keep.guards.total === 9 && keep.guards.keepIds.join() === "g6");
t("減らさない守り: 見込みは上限の内・足した問題の部の回に入る", keep.est.usdPerGroup <= 0.3 + 1e-9 && keep.est.byPart.added.problems === 2 && keep.repsOf.g6 === 1 && planLines(keep).join("\n").includes("減らさない守り"));

console.log(`realmiss-plan ok ${n}`);
