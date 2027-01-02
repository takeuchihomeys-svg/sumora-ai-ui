// 2026-12-23 W2（統括役の頼み: 1晩の上限 $10 に収める・問題ごとの段・外れ→足した問題→守り・守りは場面ごとに同じ割合で減らし明晩に回す）
// 実行: npx tsx scripts/lib/__tests__/realmiss-plan.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { choosePlanFile, groupCapOfPlan, groupCapsOf, interleaveByScene, largestRemainder, lastIncludedOf, missCycleText, missRotLine, nightsBetween, onCostRatioOf, onRatioText, PLAN_ON_RATIO_DEFAULT, PLAN_ON_RATIO_NIGHTS, PLAN_UNIT, planHeadLine, planLines, planNight, prevAddedDeferredOf, queueCapArgsOf, ratioNightsOf, resolvePlanFile, stageWhyOf, type NightPlan, type OnRatio, type PlanProblem, type RatioNightIn, type RatioNoteLite, type RatioSide } from "../realmiss-plan";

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
const placed = (p: NightPlan) => [...p.parts.miss, ...p.parts.added, ...p.parts.guard, ...(p.addedDeferred ?? []).map((d) => d.id), ...p.guards.deferred.map((d) => d.id), ...(p.missRot?.deferred ?? []).map((d) => d.id)];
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

// ─── 2026-12-30 W2（#1918 (b)・統括役 12/30 13時台）: 上限を main 1 : 全部 on 比 で分ける（比は前の3晩の外れの回の1問あたりの額の比の中ほど・無ければ 1.3） ───
// 形＝組み方の手の中の1つの手（上限を組に分ける）の中身。分かれ道は 比がある／無い だけ。守りの減らし方は変えない（同じ main の上限なら同じ組み方）
// 本物の控え（exam-night の results/rt-main|on-MMDD.realmiss.json の外れの回・額は 3桁に丸めた）
const S = (usd: number | null, done: number | null): RatioSide => ({ usd, done });
const NIGHTS: RatioNightIn[] = [
  { night: "2026-12-25", main: S(1.221, 51), on: S(1.649, 51) },
  { night: "2026-12-26", main: S(1.531, 51), on: S(1.893, 49) }, // 全部 on は組の上限で途中（49/51）＝1問あたりで比べる
  { night: "2026-12-27", main: S(1.759, 51), on: S(1.905, 41) },
  { night: "2026-12-28", main: S(2.138, 51), on: S(2.932, 51) },
  { night: "2026-12-29", main: S(1.141, 51), on: S(0, 0) }, // 全部 on は通信の落ちで結果の行 0
];
const r30 = onCostRatioOf(NIGHTS, "2026-12-30");
t("比: 12/30 の晩は 12/29 を数えず（全部 on の結果 0）12/28 1.371・12/27 1.347・12/26 1.287 の中ほど 1.347", r30.from === "measured" && r30.value === 1.347 && r30.used.map((u) => `${u.night}:${u.ratio}`).join() === "2026-12-28:1.371,2026-12-27:1.347,2026-12-26:1.287" && r30.skipped.length === 1 && r30.skipped[0].night === "2026-12-29" && r30.skipped[0].why.includes("全部 on の外れの回で結果の行のある問題 0（10問より少ない）"));
const r28 = onCostRatioOf(NIGHTS, "2026-12-28");
t("比: 12/28 の晩はその前の3晩（12/27・12/26・12/25 1.351）＝その晩と後の晩は数えない", r28.value === 1.347 && r28.used.map((u) => u.night).join() === "2026-12-27,2026-12-26,2026-12-25" && !r28.used.some((u) => u.night >= "2026-12-28"));
t("比: 途中で止まった回は1問あたり（12/27 の全部 on 41問 $1.905 ÷ main 51問 $1.759 ＝ 1.347・額だけの比 1.083 ではない）", onCostRatioOf([NIGHTS[2]]).used[0].ratio === 1.347);
t("比: 前の晩が無い・数えられる晩が無い＝既定 1.3（最初の晩）", (() => { const a = onCostRatioOf([]), b = onCostRatioOf([NIGHTS[4]]); return a.from === "default" && a.value === PLAN_ON_RATIO_DEFAULT && a.value === 1.3 && b.from === "default" && b.value === 1.3 && b.skipped.length === 1; })());
t("比: 2晩だけなら真ん中2つの平均・1晩ならその晩", (() => { const two = onCostRatioOf(NIGHTS.slice(2, 4)); const one = onCostRatioOf([NIGHTS[0]]); return two.value === Math.round(((1.347 + 1.371) / 2) * 1000) / 1000 && one.value === 1.351; })());
t("比: 数えるのは新しい方から3晩まで（4晩あっても古い 12/25 は使わない）", (() => { const r = onCostRatioOf(NIGHTS.slice(0, 4)); return r.used.length === PLAN_ON_RATIO_NIGHTS && !r.used.some((u) => u.night === "2026-12-25"); })());
// 悪い入力: 片方の控えが無い・10問より少ない・額が 0／null／NaN・晩が空・同じ晩が2つ（先の物）・並びがばらばら
t("比（悪い入力）: 控えが無い・問題が少ない・額が読めない晩は数えず訳を残す", (() => {
  const r = onCostRatioOf([{ night: "2026-12-20", main: null, on: S(1, 50) }, { night: "2026-12-21", main: S(1, 9), on: S(1, 50) }, { night: "2026-12-22", main: S(1, 50), on: S(0, 50) }, { night: "2026-12-23", main: S(Number.NaN, 50), on: S(1, 50) }, { night: "2026-12-24", main: S(1, 50), on: S(null, 50) }]);
  return r.from === "default" && r.skipped.length === 5 && r.skipped.some((s) => s.why.includes("main の控え")) && r.skipped.some((s) => s.why.includes("main の外れの回で結果の行のある問題 9")) && r.skipped.filter((s) => s.why.includes("額が読めない")).length === 3;
})());
t("比（悪い入力）: 晩が空の物は数えない・同じ晩は先の物・並びに依らない", (() => {
  const r = onCostRatioOf([{ night: "", main: S(1, 50), on: S(9, 50) }, { night: "2026-12-26", main: S(1, 50), on: S(1.2, 50) }, { night: "2026-12-26", main: S(1, 50), on: S(2, 50) }, { night: "2026-12-25", main: S(1, 50), on: S(1.1, 50) }]);
  const back = onCostRatioOf([{ night: "2026-12-25", main: S(1, 50), on: S(1.1, 50) }, { night: "2026-12-26", main: S(1, 50), on: S(1.2, 50) }]);
  return r.used.map((u) => `${u.night}:${u.ratio}`).join() === "2026-12-26:1.2,2026-12-25:1.1" && back.used.map((u) => u.night).join() === "2026-12-26,2026-12-25";
})());
// 組ごとの上限
const c7 = groupCapsOf(7, 2, 1.347);
t("上限: $7 を main 1 : 全部 on 1.347 で分ける（2.983 : 4.017・合計は $7 のまま）", c7.main === 2.982531 && c7.on === 4.017469 && Math.abs(c7.main + c7.on - 7) < 1e-5 && Math.abs(c7.on / c7.main - 1.347) < 1e-5);
t("上限（悪い入力）: 比が 0・負・NaN は等しく割る・組が 1 なら main は上限の全部", (() => { const z = groupCapsOf(7, 2, 0), ng = groupCapsOf(7, 2, -1), na = groupCapsOf(7, 2, Number.NaN), one = groupCapsOf(7, 1, 1.3); return z.main === 3.5 && z.on === 3.5 && ng.main === 3.5 && na.on === 3.5 && one.main === 7; })());
// 組み方: 比があれば守りを選ぶ線は main の上限・全部 on の見込みは main×比で全部 on の上限の内・守りの減らし方は同じ
const R = (value: number): OnRatio => ({ value, from: "measured", used: [{ night: "2026-12-28", ratio: value }], skipped: [] });
const sp = planNight({ problems, capUsd: 0.6, groups: 2, reps, onRatio: R(1.5) });
t("比あり: caps の合計は上限・perGroupCapUsd は main の上限・守りは等しく割る時より少ない", !!sp.caps && Math.abs(sp.caps.main + sp.caps.on - 0.6) < 1e-6 && sp.perGroupCapUsd === sp.caps.main && sp.caps.main === 0.24 && sp.guards.kept < cut.guards.kept);
t("比あり: main の見込みは main の上限の内・全部 on の見込み（main×比）は全部 on の上限の内・合計は2つの和", sp.est.usdPerGroup <= sp.caps!.main + 1e-9 && sp.est.usdOn !== undefined && Math.abs(sp.est.usdOn - sp.est.usdPerGroup * 1.5) < 1e-6 && sp.est.usdOn <= sp.caps!.on + 1e-9 && Math.abs(sp.est.usdTotal - (sp.est.usdPerGroup + sp.est.usdOn)) < 1e-6);
t("比あり: 守りの減らし方は今のまま（同じ main の上限を等しく割った組み方と同じ問題・同じ順・同じ減らした場面）", (() => { const eq = planNight({ problems, capUsd: 2 * sp.caps!.main, groups: 2, reps }); return JSON.stringify(eq.parts) === JSON.stringify(sp.parts) && JSON.stringify(eq.guards) === JSON.stringify(sp.guards) && JSON.stringify(eq.draftIds) === JSON.stringify(sp.draftIds); })());
t("比 1: 等しく割る時と同じ問題（上限 $0.6 を 0.3 : 0.3）", (() => { const one = planNight({ problems, capUsd: 0.6, groups: 2, reps, onRatio: R(1) }); return one.caps?.main === 0.3 && one.caps.on === 0.3 && JSON.stringify(one.parts) === JSON.stringify(cut.parts); })());
t("比なし: 前と1字も同じ組み方（caps・onRatio・usdOn の鍵が無い）", (() => { const a = planNight({ problems, capUsd: 0.6, groups: 2, reps }), b = planNight({ problems, capUsd: 0.6, groups: 2, reps, onRatio: null }); return JSON.stringify(a) === JSON.stringify(cut) && JSON.stringify(b) === JSON.stringify(cut) && !("caps" in a) && !("onRatio" in a) && !("usdOn" in a.est); })());
t("比あり・外れだけで超える: 注は main の組の上限で出す（外れは落とさない）", (() => { const o2 = planNight({ problems, capUsd: 0.1, groups: 2, reps, onRatio: R(1.3) }); return !!o2.over && o2.over.includes("main の組の上限") && o2.over.includes("外れは減らさない") && o2.parts.miss.length === 2 && o2.guards.kept === 0; })());
t("比あり: 組み方のファイルの比は写し（後で元を変えても組み方は変わらない）", (() => { const src = R(1.4); const p = planNight({ problems, capUsd: 0.6, groups: 2, reps, onRatio: src }); src.used[0].ratio = 9; src.skipped.push({ night: "x", why: "y" }); return p.onRatio!.used[0].ratio === 1.4 && p.onRatio!.skipped.length === 0; })());
// 読む行と組の上限
t("組の上限: 比のある組み方は組ごと・前の版（caps なし）は perGroupCapUsd", groupCapOfPlan(sp, "main") === sp.caps!.main && groupCapOfPlan(sp, "on") === sp.caps!.on && groupCapOfPlan(cut, "on") === cut.perGroupCapUsd && groupCapOfPlan({ perGroupCapUsd: 3.5 }, "main") === 3.5);
t("口の頭の1行: 上限の分け方・使った比と晩・問題の数（両方の組で同じ）・見込み・この組の上限", (() => {
  const p = planNight({ problems, capUsd: 7, groups: 2, reps, onRatio: r30 });
  const l = planHeadLine(p, "on"), m = planHeadLine(p, "main");
  return l.startsWith("組み方（#1918）: 上限 $7.00＝main $2.98 : 全部 on $4.02（比 1.347＝前の晩の全部 on と main の外れの回の1問あたりの額の比の中ほど（12/28 1.371・12/27 1.347・12/26 1.287・数えない晩 12/29（")
    && l.includes("・問題 13（両方の組で同じ・外れ 2・足した 1・守り 10）・") && l.includes(`見込み main $${p.est.usdPerGroup.toFixed(2)}・全部 on $${p.est.usdOn!.toFixed(2)}`) && l.endsWith("この組 全部 on（上限 $4.02）") && m.endsWith("この組 main（上限 $2.98）");
})());
t("口の頭の1行: 比の無い前の版の組み方は「等しく割る」・既定の比は「前の晩の比が無い」", (() => { const old = planHeadLine(cut, "on"); const d = planHeadLine(planNight({ problems, capUsd: 7, groups: 2, reps, onRatio: onCostRatioOf([]) }), "main"); return old.includes("比の無い前の版の組み方＝等しく割る") && old.includes("この組 全部 on（上限 $0.30）") && d.includes("比 1.3＝前の晩の比が無い（既定）"); })());
t("読む行: 比のある組み方は分け方・比・main と全部 on の見込み", (() => { const l = planLines(sp).join("\n"); return l.includes("＝main $0.24 : 全部 on $0.36（main 1 : 全部 on 比）") && l.includes("  比 1.5＝") && l.includes("全部 on の見込み $") && l.includes("（main×比）"); })());
t("比の読む字: 測った晩と数えない晩の訳", onRatioText(r30).includes("12/28 1.371・12/27 1.347・12/26 1.287・数えない晩 12/29（全部 on の外れの回で結果の行のある問題 0（10問より少ない））") && onRatioText(onCostRatioOf([])) === "比 1.3＝前の晩の比が無い（既定）");
// 控えから晩ごとの2組（ratioNightsOf）: 全部 on の控えごとに main の控えと組・晩は組み方のファイルの名前・無ければ時刻の晩・半分ずつの組は数えない
const PLAN = (d: string) => `C:/x/exam-cache/realmiss-candidates/${d}-plan.json`;
const NOTE = (label: string, group: string, o: Partial<RatioNoteLite> = {}): RatioNoteLite => ({ label, group, half: null, main: null, plan: null, at: "2026-12-28T13:00:00.000Z", parts: [], ...o });
const M = (label: string, spentUsd: number | null, done?: number | null) => ({ key: "m", label: `${label}-m`, spentUsd, ...(done === undefined ? {} : { done }) });
const doneOf = (label: string) => (label === "rt-on-1228-m" ? 51 : label === "rt-main-1227-m" ? 51 : null);
const nightOfAt = (ms: number) => new Date(ms + 9 * 3600_000 - 12 * 3600_000).toISOString().slice(0, 10);
const RN = ratioNightsOf([
  NOTE("rt-main-1228", "main", { plan: PLAN("20261228"), parts: [M("rt-main-1228", 2.138, 51)] }),
  NOTE("rt-on-1228", "on", { main: "rt-main-1228", plan: PLAN("20261228"), parts: [M("rt-on-1228", 2.932)] }), // done の無い前の版＝結果の行から数える
  NOTE("rt-main-1227", "main", { at: "2026-12-27T13:00:00.000Z", parts: [M("rt-main-1227", 1.759)] }), // 組み方のファイルの名前が無い＝時刻の晩
  NOTE("rt-on-1227", "on", { main: "rt-main-1227", at: "2026-12-27T13:30:00.000Z", parts: [M("rt-on-1227", 1.905, 41)] }),
  NOTE("rt-on-1227h", "on", { main: "rt-main-1227", half: "a", at: "2026-12-27T15:00:00.000Z", parts: [M("rt-on-1227h", 9, 50)] }), // 半分ずつ＝数えない
  NOTE("rt-on-1226", "on", { main: null, at: "2026-12-26T13:30:00.000Z", parts: [M("rt-on-1226", 1.893, 49)] }), // main の名が無い＝組にしない
], doneOf, nightOfAt);
t("控え→晩: 組み方の名前の晩・時刻の晩・done の無い控えは結果の行から・半分ずつと main の名の無い控えは数えない", RN.length === 2 && JSON.stringify(RN.find((x) => x.night === "2026-12-28")) === JSON.stringify({ night: "2026-12-28", main: { usd: 2.138, done: 51 }, on: { usd: 2.932, done: 51 } }) && JSON.stringify(RN.find((x) => x.night === "2026-12-27")) === JSON.stringify({ night: "2026-12-27", main: { usd: 1.759, done: 51 }, on: { usd: 1.905, done: 41 } }));
t("控え→晩→比: 本物の形の2晩で比（12/28 1.371・12/27 1.347）", (() => { const r = onCostRatioOf(RN, "2026-12-30"); return r.used.map((u) => `${u.night}:${u.ratio}`).join() === "2026-12-28:1.371,2026-12-27:1.347" && r.value === Math.round(((1.371 + 1.347) / 2) * 1000) / 1000; })());
t("控え→晩（悪い入力）: main の控えが無い・外れの回が無い・額が null は片側 null（比は数えない）・時刻も組み方も無い控えは晩にしない", (() => {
  const r = ratioNightsOf([
    NOTE("rt-on-1225", "on", { main: "rt-main-1225", plan: PLAN("20261225"), parts: [M("rt-on-1225", 1.649, 51)] }),
    NOTE("rt-main-1224", "main", { plan: PLAN("20261224"), parts: [{ key: "a", label: "rt-main-1224-a", spentUsd: 1 }] }),
    NOTE("rt-on-1224", "on", { main: "rt-main-1224", plan: PLAN("20261224"), parts: [M("rt-on-1224", null, 51)] }),
    NOTE("rt-on-1223", "on", { main: "rt-main-1223", at: null, parts: [M("rt-on-1223", 1, 51)] }),
    NOTE("rt-on-1222", "on", { main: "rt-main-1222", parts: null }),
  ], () => null, nightOfAt);
  const ratio = onCostRatioOf(r);
  return r.length === 2 && r.find((x) => x.night === "2026-12-25")?.main === null && JSON.stringify(r.find((x) => x.night === "2026-12-24")) === JSON.stringify({ night: "2026-12-24", main: null, on: { usd: null, done: 51 } }) && ratio.from === "default" && ratio.skipped.length === 2;
})());
t("控え→晩: 同じ晩の2つの全部 on は新しい控えが先（onCostRatioOf は先の物を使う）", (() => {
  const r = ratioNightsOf([
    NOTE("rt-main-1224", "main", { plan: PLAN("20261224"), parts: [M("rt-main-1224", 1, 50)] }),
    NOTE("rt-on-1224", "on", { main: "rt-main-1224", plan: PLAN("20261224"), at: "2026-12-24T13:00:00.000Z", parts: [M("rt-on-1224", 1.1, 50)] }),
    NOTE("rt-on-1224r", "on", { main: "rt-main-1224", plan: PLAN("20261224"), at: "2026-12-24T16:00:00.000Z", parts: [M("rt-on-1224r", 1.5, 50)] }),
  ], () => null, nightOfAt);
  return r.length === 2 && r[0].on?.usd === 1.5 && onCostRatioOf(r).used.length === 1 && onCostRatioOf(r).used[0].ratio === 1.5;
})());
t("控え→晩: 晩は main の控えの組み方で決める（全部 on が晩をまたいで流れても main の晩）", (() => {
  const r = ratioNightsOf([
    NOTE("rt-main-1227", "main", { plan: PLAN("20261227"), parts: [M("rt-main-1227", 1, 50)] }),
    NOTE("rt-on-1227", "on", { main: "rt-main-1227", plan: null, at: "2026-12-28T13:00:00.000Z", parts: [M("rt-on-1227", 1.2, 50)] }),
  ], () => null, nightOfAt);
  return r.length === 1 && r[0].night === "2026-12-27";
})());
// 係に積む2行の上限の字（queueCapArgsOf）
t("積む上限: 比のある組み方は組ごとに2桁（2.98・4.02）・前の版は perGroupCapUsd・手の --cap-usd は2組同じ・上限が読めない前の版は上限÷組", (() => {
  const a = queueCapArgsOf({ caps: { main: 2.982531, on: 4.017469 }, perGroupCapUsd: 2.982531 }, { capUsd: 7, groups: 2 });
  const b = queueCapArgsOf({ perGroupCapUsd: 3.5 }, { capUsd: 7, groups: 2 });
  const c = queueCapArgsOf({ caps: { main: 2.98, on: 4.02 }, perGroupCapUsd: 2.98 }, { capUsd: 7, groups: 2 }, "1.5");
  const d = queueCapArgsOf({ perGroupCapUsd: Number.NaN }, { capUsd: 7, groups: 0 });
  return a.main === "2.98" && a.on === "4.02" && b.main === "3.5" && b.on === "3.5" && c.main === "1.5" && c.on === "1.5" && d.main === "7" && d.on === "7";
})());

// ─── 2027-01-01 W2（#2225・統括役 01/01 18時台「晩の組み方 → ア（回す外れの部）」）: 外れも場面ごとに回す・直した印と新しい外れは先に流す・一回りの晩数 ───
// 形＝組み方の手の中の外れの部の分かれ道（先に流す／回す）。額の順は 先に流す外れ＋足した問題＋減らさない守り → 回す外れ → 守り。どの問題も1か所にだけ入る
const F = (id: string, scene: string, draft = false): PlanProblem => ({ ...P(id, "miss", scene, draft), fixed: true });
const rotProblems: PlanProblem[] = [
  F("f1", "X"), P("m1", "miss", "s1", true),
  ...Array.from({ length: 6 }, (_, i) => P(`r${i + 1}`, "miss", "X", false)),
  P("r7", "miss", "Y", false), P("r8", "miss", "Y", false),
  P("a1", "added", "足す:x", true),
  ...Array.from({ length: 4 }, (_, i) => P(`g${i + 1}`, "guard", "A", false)),
];
// 前の晩の組み方: 12/29 に r3 だけ・12/30 に ほかの回す外れ・12/31 に直した印の f1（m1 はどの晩の外れの部にも無い＝新しい）
const histPlans = [
  { night: "2026-12-29", parts: { miss: ["r3"], guard: ["g1"] } },
  { night: "2026-12-30", parts: { miss: ["r1", "r2", "r4", "r5", "r6", "r7", "r8"] } },
  { night: "2026-12-31", parts: { miss: ["f1"] } },
];
const lastMiss = lastIncludedOf(histPlans, "miss");
t("外れの前の晩: part=miss は外れの部だけ・既定（守り）は今まで通り守りの部だけ", lastMiss.get("r3") === "2026-12-29" && lastMiss.get("r1") === "2026-12-30" && !lastMiss.has("g1") && !lastMiss.has("m1") && lastIncludedOf(histPlans).get("g1") === "2026-12-29" && !lastIncludedOf(histPlans).has("r1"));
t("外れの前の晩（悪い入力）: 外れの部の無い前の版のファイル・守りから外れに変わった問題は新しい", lastIncludedOf([{ night: "2026-12-28", parts: { guard: ["x"] } }, { night: "2026-12-27" }], "miss").size === 0);
// 1組 $0.27: 先に流す f1 $0.03＋m1 $0.045＋足した a1 $0.045＝$0.12 → 残り $0.15（5問）を 回す外れ 8 と守り 4 で同じ割合に（3 と 2・統括役 01/01 19時台 イ）
const rt = planNight({ problems: rotProblems, capUsd: 0.54, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" });
t("回す（イ）: 残りの額を回す外れと守りで同じ割合＝回す 3/8（場面 X 2/6・Y 1/2）・守り 2/4・次の晩へ r2,r4,r5,r6,r8", rt.missRot?.total === 8 && rt.missRot.kept === 3 && rt.missRot.deferred.map((d) => d.id).join() === "r2,r4,r5,r6,r8" && rt.missRot.byScene.map((s) => `${s.scene}${s.kept}/${s.total}`).join() === "X2/6,Y1/2" && rt.guards.kept === 2 && rt.parts.guard.join() === "g1,g2" && rt.over === null);
t("回す: 外れの部の順は 先に流す（表の順）→ 回す外れ（場面を交互・場面の中は入った晩が古い r3 から）", rt.parts.miss.join() === "f1,m1,r3,r7,r1");
t("先に流す: 直した印 f1（前の晩に入っていても回さない）と新しい m1・減らさない", JSON.stringify(rt.missRot?.first) === JSON.stringify({ fixed: ["f1"], fresh: ["m1"] }) && !rt.missRot!.deferred.some((d) => d.id === "f1" || d.id === "m1"));
t("回す: 見込みは上限の内・外れの部の数と回数・どの問題も1か所にだけ", rt.est.usdPerGroup <= 0.27 + 1e-9 && rt.est.byPart.miss.problems === 5 && rt.est.byPart.guard.problems === 2 && !("r5" in rt.repsOf) && rt.repsOf.r3 === 1 && conserved(rt, rotProblems));
t("一回り: 見込み 3晩（8問を1晩3問）・今夜入れた外れは前から最長 4晩（r3 12/29→01/02）・待ち最長 3晩", JSON.stringify(rt.missRot?.cycle) === JSON.stringify({ estNights: 3, ranGapMax: 4, waitMax: 3 }));
// 同じ割合: 残り $0.24（8問）は 回す 5・守り 3／残り $0.30（10問）は 回す 7・守り 3／全部入る額は 回す 8・守り 4（一回り 1晩・待ちなし）
const rt24 = planNight({ problems: rotProblems, capUsd: 0.72, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" });
const rt30 = planNight({ problems: rotProblems, capUsd: 0.84, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" });
const rtAll = planNight({ problems: rotProblems, capUsd: 2, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" });
t("同じ割合: 残りの額に入る数を 回す外れ 8 : 守り 4 で割る（$0.24＝5 と 3・$0.30＝7 と 3・全部入れば 8 と 4＝一回り 1晩・待ちなし）", rt24.missRot?.kept === 5 && rt24.guards.kept === 3 && rt30.missRot?.kept === 7 && rt30.guards.kept === 3 && rtAll.missRot?.kept === 8 && rtAll.guards.kept === 4 && rtAll.missRot.cycle.estNights === 1 && rtAll.missRot.cycle.waitMax === null && rtAll.missRot.deferred.length === 0 && [rt24, rt30, rtAll].every((p) => conserved(p, rotProblems)));
// 晩を続けて回す（前の晩の組み方を足していく）: 1問の場面 s1 の m1（下書き）も負け続けない・守りもまだ入っていない物から・直した印は毎晩先に
const nights: NightPlan[] = [];
(() => { const plans: Array<{ night: string; parts?: { miss?: string[]; guard?: string[] } }> = [...histPlans]; for (let d = 2; d <= 8; d++) { const night = `2027-01-0${d}`; const p = planNight({ problems: rotProblems, capUsd: 0.54, groups: 2, reps, lastMissIncluded: lastIncludedOf(plans, "miss"), lastIncluded: lastIncludedOf(plans), night }); nights.push(p); plans.push({ night, parts: p.parts }); } })();
const inFirst = (n: number, id: string, part: "miss" | "guard") => nights.slice(0, n).some((p) => p.parts[part].includes(id));
t("続けて回す: 01/02 は 前に入っていない守り g2,g3 から（g1 は 12/29 に入った）・外れは r3,r7,r1", nights[0].parts.miss.join() === "f1,m1,r3,r7,r1" && nights[0].parts.guard.join() === "g2,g3");
t("続けて回す: 回す外れは4晩のうちに全部入る（1問の場面 s1 の m1 は回す側になってから 01/03・01/04 は待ち 01/05 に入る）・守りは2晩のうちに全部", ["m1", "r1", "r2", "r3", "r4", "r5", "r6", "r7", "r8"].every((id) => inFirst(4, id, "miss")) && !nights[1].parts.miss.includes("m1") && !nights[2].parts.miss.includes("m1") && nights[3].parts.miss.includes("m1") && ["g1", "g2", "g3", "g4"].every((id) => inFirst(2, id, "guard")));
t("続けて回す: 直した印 f1 は毎晩先頭・待ちの最長は 4晩まで・どの晩も上限の内・守りは毎晩 2", nights.every((p) => p.parts.miss[0] === "f1" && (p.missRot?.cycle.waitMax ?? 0) <= 4 && p.est.usdPerGroup <= 0.27 + 1e-9 && p.guards.kept === 2));
// 明晩の形の偽の表（12/31 の表の形: 外れ 86＝直した印 1＋回す 85・27場面／足した 29（下書き 18）＋減らさない守り 1／守り 133・13場面・上限 $7・比 1.3）
const fakeProblems: PlanProblem[] = (() => {
  const ps: PlanProblem[] = []; let i = 0, gi = 0;
  [12, 7, 6, 5, 5, 3, 3, 3, 2, 1, 1, 1, 1, 1, 7, 7, 4, 4, 2, 2, 2, 2, 1, 1, 1, 1, 1].forEach((n, s) => { for (let j = 0; j < n; j++, i++) ps.push({ ...P(`fm${i}`, "miss", `S${s}`, i % 2 === 0), ...(i === 0 ? { fixed: true } : {}) }); });
  for (let j = 0; j < 29; j++) ps.push(P(`fa${j}`, "added", "足す:x", j < 18));
  ps.push({ ...P("fk0", "guard", "G0", false), keep: true });
  [29, 20, 17, 12, 11, 11, 9, 9, 8, 3, 2, 1, 1].forEach((n, s) => { for (let j = 0; j < n; j++, gi++) ps.push(P(`fg${gi}`, "guard", `G${s}`, gi % 4 === 0)); });
  return ps;
})();
const fake = planNight({ problems: fakeProblems, capUsd: 7, groups: 2, reps, onRatio: { value: 1.3, from: "default", used: [], skipped: [] }, lastMissIncluded: new Map(fakeProblems.filter((p) => p.part === "miss").map((p) => [p.id, "2027-01-01"] as const)), night: "2027-01-02" });
t("明晩の形（偽の表）: 外れも守りも 1 以上・回す外れ 20前後（21/85）・守り 30前後（33/133）・同じ割合・上限の内・注なし", fakeProblems.filter((p) => p.part === "miss").length === 86 && fake.missRot!.kept >= 1 && fake.guards.kept >= 1 && fake.missRot!.kept >= 15 && fake.missRot!.kept <= 25 && fake.guards.kept >= 25 && fake.guards.kept <= 38 && fake.missRot!.kept === 21 && fake.guards.kept === 33 && Math.abs(fake.missRot!.kept / 85 - fake.guards.kept / 133) < 0.02 && fake.est.usdPerGroup <= fake.caps!.main + 1e-9 && fake.over === null && fake.est.byPart.miss.problems === 22);
// 先に流す外れだけで超える: 回す外れと守りは 0・注・先に流す外れは落とさない
const rtOver = planNight({ problems: rotProblems, capUsd: 0.2, groups: 2, reps, lastMissIncluded: lastMiss, night: "2027-01-02" });
t("超える: 先に流す外れと足した問題だけで超える＝回す外れ 0・守り 0・注（直した印・新しい・回す数）・先に流す外れは残る", rtOver.missRot?.kept === 0 && rtOver.guards.kept === 0 && rtOver.parts.miss.join() === "f1,m1" && !!rtOver.over && rtOver.over.includes("先に流す外れ（直した印 1・新しい 1）") && rtOver.over.includes("回す外れ 8問と守りは0") && rtOver.missRot.cycle.estNights === null && conserved(rtOver, rotProblems));
// 前の組み方が無い・晩が無い
const noHist = planNight({ problems: rotProblems, capUsd: 0.54, groups: 2, reps });
t("前の組み方が無い（最初の晩）: 外れは全部新しい＝全部先に流す（表の順・今まで通り）・回す外れなし", noHist.parts.miss.join() === "f1,m1,r1,r2,r3,r4,r5,r6,r7,r8" && noHist.missRot?.total === 0 && noHist.missRot.first.fresh.length === 9 && noHist.missRot.cycle.estNights === null);
t("晩が無い: 一回りの見込みは出す・前からの晩と待ちは数えない", (() => { const x = planNight({ problems: rotProblems, capUsd: 0.54, groups: 2, reps, lastMissIncluded: lastMiss }); return x.missRot?.cycle.estNights === 3 && x.missRot.cycle.ranGapMax === null && x.missRot.cycle.waitMax === null && x.parts.miss.join() === rt.parts.miss.join(); })());
t("晩の数: 年をまたぐ・読めない晩は null（前から・待ちに数えない）", nightsBetween("2026-12-30", "2027-01-02") === 3 && nightsBetween("x", "2027-01-02") === null && planNight({ problems: rotProblems, capUsd: 0.54, groups: 2, reps, lastMissIncluded: new Map([...lastMiss].map(([k]) => [k, "?"])), night: "2027-01-02" }).missRot?.cycle.ranGapMax === null);
// 端数の場面（staleOf）: 渡さない・全部同じ晩なら今まで通り／古い晩の場面が端数を先に取る
t("端数の場面: 次に選ぶ物が古い場面から（同じ晩・渡さない時は剰余の順＝今まで通り）", (() => {
  const sz = [{ scene: "big", n: 6 }, { scene: "one", n: 1 }];
  const plain = largestRemainder(sz, 3), same = largestRemainder(sz, 3, new Map([["big", "2027-01-01"], ["one", "2027-01-01"]])), stale = largestRemainder(sz, 3, new Map([["big", "2027-01-02"], ["one", "2026-12-30"]]));
  return plain.get("big") === 3 && plain.get("one") === 0 && same.get("big") === 3 && same.get("one") === 0 && stale.get("big") === 2 && stale.get("one") === 1;
})());
// 読む行
t("読む行: 回す外れの部の1行・次の晩へ回した外れの場面・口の頭の1行に 回す外れ 3/8（一回り 見込み 3晩）", (() => {
  const l = planLines(rt).join("\n"), h = planHeadLine(rt, "main");
  return l.includes("  外れの部: 回す外れ 8問のうち 3問（38%）・次の晩へ 5問・先に流す外れ（減らさない）: 直した印 1・新しい 1・一回り 見込み 3晩（回す 8問を1晩 3問）・今夜入れた外れは前に入ってから最長 4晩・次の晩へ回した外れの待ち 最長 3晩")
    && l.includes("  次の晩へ回した外れの場面: X 4/6・Y 1/2") && h.includes("守り 2）・回す外れ 3/8（一回り 見込み 3晩）・見込み 1組");
})());
t("読む行: 回す外れなし＝外れは全部流す・回らない晩・前の版のファイル（missRot 無し）は行なし", missRotLine(noHist) === "外れの部: 回す外れなし（先に流す外れ（減らさない）: 直した印 1・新しい 9＝外れは全部流す）" && missCycleText(rtOver.missRot) === "一回り 回らない（回す 8問のうち今夜 0問）・次の晩へ回した外れの待ち 最長 4晩" && missRotLine({}) === null && missCycleText(undefined) === null && !planLines({ ...cut, missRot: undefined }).join("\n").includes("外れの部:") && planHeadLine(rtOver, "on").includes("回す外れ 0/8（回らない）"));

// つながり（#2225）: 係の組み方が外れの前の晩・今夜の晩・直した印を渡し、比べのファイルに次の晩へ回した外れを残す
t("つながり: realmiss-table-run が lastMissIncluded（外れの部）・night・fixed（直した印の札）を渡し、比べに deferredMisses を残す", (() => {
  const run = readFileSync(join(__dirname, "..", "..", "realmiss-table-run.ts"), "utf8");
  return run.includes('lastMissIncluded: lastIncludedOf(before, "miss"), night: nightDay()') && run.includes('(r.kind === "miss" && (r.tags ?? []).includes(FIXED_TAG) ? { fixed: true } : {})') && run.includes("deferredMisses: plan?.missRot?.deferred ?? []") && run.includes("parts?: { guard?: string[]; miss?: string[]; added?: string[] }"); // 2027-01-02 W2（#2297）: 持ち越しは足した問題の部も読む
})());

console.log(`realmiss-plan ok ${n}`);
