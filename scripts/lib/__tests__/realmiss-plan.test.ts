// 2026-12-23 W2（統括役の頼み: 1晩の上限 $10 に収める・問題ごとの段・外れ→足した問題→守り・守りは場面ごとに同じ割合で減らし明晩に回す）
// 実行: npx tsx scripts/lib/__tests__/realmiss-plan.test.ts
import assert from "node:assert/strict";
import { choosePlanFile, interleaveByScene, largestRemainder, lastIncludedOf, PLAN_UNIT, planLines, planNight, prevAddedDeferredOf, resolvePlanFile, stageWhyOf, type NightPlan, type PlanProblem } from "../realmiss-plan";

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

// ─── 2026-12-27 W2（#1707）: 足した組（a）を次の晩へ回す口（--defer-added・既定 off） ───
// 形＝組み方の手の中の分かれ道（今夜流す／次の晩へ）。合流＝次の晩は口を付けなければ名簿の全部が流れる。どの問題も 今夜の3つの部・次の晩へ回した足した問題・明晩に回した守り のどれか1つにだけ入る（落ちない・重ならない）
const placed = (p: NightPlan) => [...p.parts.miss, ...p.parts.added, ...p.parts.guard, ...(p.addedDeferred ?? []).map((d) => d.id), ...p.guards.deferred.map((d) => d.id)];
const conserved = (p: NightPlan, ps: ReadonlyArray<PlanProblem>) => { const xs = placed(p); return xs.length === ps.length && new Set(xs).size === ps.length && ps.every((q) => xs.includes(q.id)); };
t("既定（口なし）: 今まで通り・回した欄は空・どの問題も1か所にだけ", cut.addedDeferred?.length === 0 && cut.addedDeferredAgain === null && conserved(cut, problems) && conserved(keep, kp) && conserved(all, problems));
t("既定: deferAdded=false と付けない時は同じ組み方", JSON.stringify(planNight({ problems: kp, capUsd: 0.6, groups: 2, reps, deferAdded: false })) === JSON.stringify(keep));
const df = planNight({ problems: kp, capUsd: 0.6, groups: 2, reps, deferAdded: true });
t("口あり: a の部は空・足した問題と減らさない守りは次の晩へ（場面と keep の印つき）", df.parts.added.length === 0 && JSON.stringify(df.addedDeferred) === JSON.stringify([{ id: "a1", scene: "足す:x" }, { id: "g6", scene: "A", keep: true }]) && df.guards.keepIds.length === 0);
t("口あり: 順は 外れ→（a は空）→守り のまま・外れは同じ・どの問題も1か所にだけ", df.parts.miss.join() === keep.parts.miss.join() && conserved(df, kp) && !df.parts.guard.includes("g6") && !df.guards.deferred.some((d) => d.id === "g6"));
t("口あり: 外した分の見込みは守りに回る（上限の内・守りは減らさない時より多い）・回した問題は回数と下書きの名簿に入らない", df.guards.kept > keep.guards.kept && df.est.usdPerGroup <= 0.3 + 1e-9 && df.est.byPart.added.problems === 0 && !("a1" in df.repsOf) && !("g6" in df.repsOf) && !df.draftIds.includes("a1"));
t("口あり: 読む行に 次の晩へ回した数（足した・減らさない守り）", (() => { const l = planLines(df).join("\n"); return l.includes("次の晩へ回した足した問題（--defer-added）: 2問（足した 1・減らさない守り 1）") && !l.includes("減らさない守り（足す問題の名簿に有る表の守り"); })());
const dfOver = planNight({ problems, capUsd: 0.1, groups: 2, reps, deferAdded: true });
t("口あり・外れだけで超える: 外れは落とさない・注に 回した数", dfOver.parts.miss.length === 2 && dfOver.guards.kept === 0 && !!dfOver.over && dfOver.over.includes("外れは減らさない") && dfOver.over.includes("足した問題 1問は次の晩へ回した") && conserved(dfOver, problems));
t("口あり・足した問題が無い晩: 既定と同じ（回す物なし）", (() => { const ps = problems.filter((p) => p.part !== "added"); const a = planNight({ problems: ps, capUsd: 0.6, groups: 2, reps, deferAdded: true }); const b = planNight({ problems: ps, capUsd: 0.6, groups: 2, reps }); return JSON.stringify(a) === JSON.stringify(b) && a.addedDeferred?.length === 0; })());
// 続けて回した問題（注だけ・止めない）と、次の晩に口を付けない時の合流
const prev = prevAddedDeferredOf([{ night: "2026-12-25" }, { night: "2026-12-26", addedDeferred: [{ id: "a1" }] }]);
t("前の組み方の晩: 一番新しい晩とその晩に回した問題", prev?.night === "2026-12-26" && prev.ids.join() === "a1");
const again = planNight({ problems: kp, capUsd: 0.6, groups: 2, reps, deferAdded: true, prevAddedDeferred: prev });
t("続けて回す: 前の晩にも回した問題だけ ⚠（g6 は前の晩に流れた）・組み方は同じ", again.addedDeferredAgain?.night === "2026-12-26" && again.addedDeferredAgain.ids.join() === "a1" && JSON.stringify(again.parts) === JSON.stringify(df.parts) && planLines(again).join("\n").includes("⚠ そのうち 1問は前の組み方の晩（2026-12-26）にも回した"));
const back = planNight({ problems: kp, capUsd: 0.6, groups: 2, reps, prevAddedDeferred: prev });
t("合流: 次の晩に口を付けなければ回した問題は流れる（既定と同じ組み方・注なし）", back.parts.added.join() === "a1,g6" && back.addedDeferredAgain === null && JSON.stringify(back.parts) === JSON.stringify(keep.parts));
// 悪い入力: 前の晩が無い・晩の無い物・回した欄が null・古い順に並んでいない
t("前の組み方の晩（悪い入力）: 無い→null・晩の無い物は数えない・回した欄 null は空・並びに依らず新しい晩", prevAddedDeferredOf([]) === null && prevAddedDeferredOf([{ night: "", addedDeferred: [{ id: "x" }] }]) === null && prevAddedDeferredOf([{ night: "2026-12-26", addedDeferred: null }])?.ids.length === 0 && prevAddedDeferredOf([{ night: "2026-12-26" }, { night: "2026-12-25", addedDeferred: [{ id: "x" }] }])?.ids.length === 0);
t("口あり・前の晩が null: 注なし", planNight({ problems: kp, capUsd: 0.6, groups: 2, reps, deferAdded: true, prevAddedDeferred: null }).addedDeferredAgain === null);

// ─── 2026-12-27 W2（#1707 ②・統括役 12/27 6時台の3つ）: 組み方のファイルの引数が積んだ引数と違う時（12/26 の晩の形: 係の関所の 7 を人の 3.7 の組が使った） ───
const A7 = "--plan-cap-usd=7 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1";
const A37 = "--plan-cap-usd=3.7 --groups=2 --repeat-miss=1 --repeat-added=1 --repeat-guard=1";
type FakePlan = { args?: string | null; at?: string | null; mark: string };
const file7: FakePlan = { args: A7, at: "2026-12-26T13:03:59.306Z", mark: "係の関所の物" };
let built = 0;
const mk = (): FakePlan => { built++; return { args: A37, at: "2026-12-26T13:59:30.000Z", mark: "作り直した物" }; };
// ① 同じ引数なら今まで通り（ファイルを使う・作らない・注なし）: main でも on でも
t("① 同じ引数: main も on もファイルを使う・作らない・注なし", [true, false].every((rebuild) => { const b = built; const r = resolvePlanFile({ ...file7, args: A37 }, A37, mk, { rebuild }); return !r.made && r.plan.mark === "係の関所の物" && r.note === null && built === b && !("replaced" in r.plan); }));
// ② 食い違う時、main は作り直して ⚠ の1行と控え（replaced に前の引数・時刻・同じ1行）
const rm = resolvePlanFile(file7, A37, mk, { rebuild: true });
t("② 食い違う・main: 今の引数で作り直す・⚠ の1行に両方の引数・控えに前の引数と時刻", rm.made && rm.plan.mark === "作り直した物" && rm.plan.args === A37 && !!rm.note && rm.note.startsWith("⚠") && rm.note.includes(A7) && rm.note.includes(A37) && rm.note.includes("作り直した") && rm.plan.replaced?.args === A7 && rm.plan.replaced.at === "2026-12-26T13:03:59.306Z" && rm.plan.replaced.note === rm.note);
// ③ on は main のファイルに従い ⚠（作らない・控えの印は付けない）
const ro = (() => { const b = built; const r = resolvePlanFile(file7, A37, mk, {}); return { r, builtNone: built === b }; })();
t("③ 食い違う・on: ファイルに従う・作らない・⚠ の1行", !ro.r.made && ro.builtNone && ro.r.plan === file7 && !!ro.r.note && ro.r.note.startsWith("⚠") && ro.r.note.includes("ファイルの組み方を使う") && !("replaced" in ro.r.plan));
// 構造: main が作り直して書いた物を、同じ引数で積んだ on が読む＝①の道（注なし・main と同じ組み方）
t("つながり: main が作り直した組み方を on が読む＝同じ引数・注なし・同じ物", (() => { const r = resolvePlanFile(rm.plan, A37, mk, {}); return !r.made && r.note === null && r.plan === rm.plan; })());
// 悪い入力: ファイルが無い・引数の欄が無い／null／空・時刻が無い・前後の空白・版の違い（--defer-added は付けた時だけ文字列に入る）
t("悪い入力: ファイルが無い→main も on も作る・注なし", [null, undefined].every((h) => [true, false].every((rebuild) => { const c = choosePlanFile(h, A37, { rebuild }); return c.use === "build" && c.note === null; })));
t("悪い入力: 引数の欄が無い／null／空＝食い違い（引数なし）・main は作り直し・on は従う", [{}, { args: null }, { args: "" }].every((h) => { const m = choosePlanFile(h, A37, { rebuild: true }), o = choosePlanFile(h, A37); return m.use === "build" && !!m.note?.includes("ファイル 引数なし") && o.use === "file" && !!o.note?.startsWith("⚠"); }));
t("悪い入力: 時刻の無いファイルは注に時刻を出さない・前後の空白は同じ引数", (() => { const c = choosePlanFile({ args: A7 }, A37, { rebuild: true }); const s = choosePlanFile({ args: ` ${A37} ` }, A37, { rebuild: true }); return !!c.note?.includes(`（ファイル ${A7}／今 `) && s.use === "file" && s.note === null; })());
t("版: 前の版のファイル（--defer-added の無い文字列）と口なしの今は同じ・口ありの今は食い違い（main は作り直す）", choosePlanFile({ args: A37 }, A37, { rebuild: true }).use === "file" && choosePlanFile({ args: A37 }, `${A37} --defer-added`, { rebuild: true }).use === "build" && choosePlanFile({ args: A37 }, `${A37} --defer-added`).use === "file");

console.log(`realmiss-plan ok ${n}`);
