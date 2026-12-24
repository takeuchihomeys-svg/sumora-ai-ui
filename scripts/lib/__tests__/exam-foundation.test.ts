// npx tsx scripts/lib/__tests__/exam-foundation.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { verdictClassOf, foundationRows, problemFlags, autoBaselineIds, foundationMorningLines, autoBaselineOn, autoQueuePicks, autoQueueOn, sceneGuardsOf, wideEffOf, foundationWideOn, foundationSceneGuardsOn, typedGuardsOf, guardKindSummary } from "../exam-foundation";
import { obsCountOf } from "../exam-dictionary";
import { nightZeroCostSteps } from "../exam-night-jobs";

assert.equal(verdictClassOf("比べた問題が少ない（両方で解いた 5/7問・悪化0とは言わない）"), "比べた問題が少ない");
assert.equal(verdictClassOf("比べられない（基準の回が無い・両方で解いた 0/6問）"), "基準なし");
assert.equal(verdictClassOf("確かな悪化0（比べた 4/4問）"), "決まった");
assert.equal(verdictClassOf("確かな悪化 1（q045）"), "悪化あり");
assert.equal(verdictClassOf(null), "読めない");
// 辞書の観測の数（q335 の形: 16回とも不合格）
assert.deepEqual(obsCountOf(Array.from({ length: 16 }, (_, k) => ({ sig: "AIX|×", at: `2026-11-${10 + (k % 9)}` }))), { obsN: 16, passN: 0 });
const P = (id: string, x: Record<string, unknown> = {}) => ({ id, type: "t", scene: "question", materials: {}, flake: { n: 2, same: 2, share: 1, flaky: false }, last: { pass: null, at: null }, unitUsd: 0.01, ...x });
const dict = { v: 1 as const, builtAt: "2026-11-29T00:00:00Z", switches: { SW_A: { sw: "SW_A", needs: [], testable: true, why: "", withMaterial: [], hit: [], none: [], marked: ["q2"] } } as never,
  problems: { q1: P("q1"), q2: P("q2", { scene: "viewing" }), q3: P("q3"), q335: P("q335", { obsN: 16, passN: 0 }), q202: P("q202", { flake: { n: 6, same: 3, share: 0.5, flaky: true } }), q9: P("q9", { flake: { n: 3, same: 1, share: 0.33, flaky: true } }) } as never };
const reach = { SW_A: { mark: "a_mark", eff: ["q1"] }, SW_B: { eff: ["q3"], notExam: "cron" } };
const jobs = [{ label: "a-1", at: "2026-11-28T13:00:00Z", switches: ["SW_A"], only: ["q1", "q2"], guards: ["q3"], verdict: "比べた問題が少ない（両方で解いた 1/2問）" }];
// 前の依頼の guards 欄だけ（EXAM_FOUNDATION_SCENE_GUARDS=off の形＝12/24 より前の今まで通り）
const rows = foundationRows({ dict, reach, jobs, nightlyBase: new Set(["q1"]), sceneGuards: false });
const a = rows.find((r) => r.sw === "SW_A")!;
assert.deepEqual([a.mark, a.eff, a.guards, a.noBase, a.last?.cls], ["a_mark", ["q1", "q2"], ["q3"], ["q2", "q3"], "比べた問題が少ない"]);
assert.equal(a.scene, "question");
const flags = problemFlags(dict);
assert.deepEqual(flags.map((f) => [f.id, f.kind]), [["q335", "いつも落ちる"], ["q202", "いつも割れる"]], "3回の揺れ（q9）は割れるに入れない");
assert.deepEqual(autoBaselineIds(rows, flags), ["q2", "q3"], "試験で測らない SW_B は積まない");
const lines = foundationMorningLines(rows, flags, "2026-11-29T00:00:00Z");
assert.equal(lines[0], "- 試験の土台（2026-11-29・スイッチ 1）: 効く問題が2問未満のスイッチ 0・基準なし 1・守りなし 0｜前の回 比べた問題が少ない 1");
assert.match(lines[1], /いつも落ちる 1（q335 16回）・いつも割れる 1（q202 同じ答え 3\/6）/);
assert.equal(autoBaselineOn({}), false); assert.equal(autoBaselineOn({ EXAM_AUTO_BASELINE: "on" }), true);
// 晩の費用0の仕事で辞書の後に作る
{ const st = nightZeroCostSteps("x.json"); const i = (f: string) => st.findIndex((s) => s.args[0] === f); assert.ok(i("scripts/build-exam-dictionary.ts") >= 0 && i("scripts/build-exam-dictionary.ts") < i("scripts/build-exam-foundation.ts")); assert.ok(st[i("scripts/build-exam-foundation.ts")].args.includes("--auto-baseline")); }
// 次の晩の組: 効く2問以上・基準あり・24時間の外・上限の内
{
  const mk = (sw: string, effN: number, noBase: string[], lastAt: string | null) => ({ sw, mark: null, eff: Array.from({ length: effN }, (_, k) => `${sw}-${k}`), guards: ["g1"], effN, guardN: 1, noBase, scene: null, last: lastAt ? { label: "x", at: lastAt, cls: "決まった" as const } : null, notExam: null });
  const now = Date.parse("2026-11-29T12:00:00Z");
  const picks = autoQueuePicks([mk("A", 3, [], null), mk("B", 5, ["q"], null), mk("C", 4, [], "2026-11-29T01:00:00Z"), mk("D", 2, [], "2026-11-27T01:00:00Z"), mk("E", 1, [], null)], () => 0.5, now, { capUsd: 8 });
  assert.deepEqual(picks.map((p) => [p.sw, p.usd]), [["A", 4], ["D", 3]], "基準なしの B・24時間の内の C・効く1問の E は選ばない・$8 の内");
  assert.deepEqual(autoQueuePicks([mk("A", 3, [], null), mk("D", 2, [], null)], () => 0.5, now, { capUsd: 5 }).map((p) => p.sw), ["A"], "上限を超える組は飛ばす");
  assert.equal(autoQueueOn({}), false);
}
{ const st = nightZeroCostSteps("x.json"); assert.ok(st.find((s) => s.args[0] === "scripts/build-exam-foundation.ts")!.args.includes("--auto-queue")); }
console.log("exam-foundation ok 20");
// 2026-11-29 作業員L: つながった相手を同じ組に（partnersOf を渡した時だけ）
{
  const mk = (sw: string) => ({ sw, mark: null, eff: [`${sw}-1`, `${sw}-2`], guards: [], effN: 2, guardN: 0, noBase: [], scene: null, last: null, notExam: null });
  const p = autoQueuePicks([mk("A")], () => 0.1, Date.parse("2026-11-29T12:00:00Z"), { partnersOf: (sw) => (sw === "A" ? ["R"] : []) });
  assert.deepEqual(p[0].partners, ["R"]);
  assert.equal(autoQueuePicks([mk("A")], () => 0.1, Date.parse("2026-11-29T12:00:00Z"))[0].partners, undefined, "渡さなければ今まで通り");
  console.log("exam-foundation の組の相手 ok");
}
// 2026-12-24 作業員W2（#1587）: 守りは前の依頼に頼らず同じ場面から・効く問題を広げる（EXAM_FOUNDATION_WIDE）・晩の組は基準の費用を足す
{
  const Q = (id: string, scene: string, x: Record<string, unknown> = {}) => P(id, { scene, last: { pass: true, at: "2026-12-01" }, obsN: 3, passN: 3, ...x });
  const d2 = { v: 1 as const, builtAt: "2026-12-24T00:00:00Z",
    switches: { SW_W: { sw: "SW_W", needs: [], testable: true, why: "", withMaterial: [], hit: ["e4"], none: ["n1"], marks: [{ mark: "w_mark", source: "手", n: 0 }], ranOn: ["e2", "n1"], marked: ["e2"], matEffect: { materials: [], problems: ["e5"] } } } as never,
    problems: { e1: Q("e1", "cost"), e2: Q("e2", "cost"), e3: Q("e3", "cost"), e4: Q("e4", "viewing"), e5: Q("e5", "cost"), g1: Q("g1", "cost"), g2: Q("g2", "cost"), g3: Q("g3", "viewing"), gx: Q("gx", "ack"),
      gf: Q("gf", "cost", { flake: { n: 6, same: 2, share: 0.33, flaky: true } }), gn: Q("gn", "cost", { neverPassed: true }), gm: Q("gm", "cost"), n1: Q("n1", "cost"), g4: Q("g4", "cost", { last: { pass: null, at: null }, obsN: 0 }) } as never };
  const pm = (sceneKey: string, marks: string[] | null) => ({ watch: 1, sceneKey, marks, via: "time" as const });
  // 印の分かる問題 6（e1・e3・gm・g2・g3・gx）: w_mark は 3/6＝半分まで（使う）・core は 4/6（ほとんどの番で立つ＝使わない）
  const prod = { e1: pm("AIX:estimate_sheet", ["w_mark"]), e3: pm("AIX:estimate_sheet", ["w_mark", "core"]), gm: pm("AIX:estimate_sheet", ["w_mark"]), g2: pm("AIX:estimate_sheet", ["core"]), g3: pm("AIX:viewing_invite", ["core"]), gx: pm("返信:短い了承・お礼", ["core"]), g1: pm("返信:質問", null) };
  const share = (m: string) => (m === "w_mark" ? 0.5 : m === "core" ? 4 / 6 : 0);
  const w = wideEffOf({ dict: d2, sw: "SW_W", reachEff: ["e1", "zz"], handMarks: ["w_mark"], prod, prodShare: share });
  assert.deepEqual([w.ids, w.src], [["e1", "e2", "e3", "gm", "e4", "e5"], { hand: 1, marked: 1, prod: 2, hit: 1, mat: 1 }], "手→前の on の印→本番の印→入力が変わった→材料の目録・辞書に無い zz は入れない");
  assert.equal(wideEffOf({ dict: d2, sw: "SW_W", handMarks: ["core"], prod, prodShare: share }).src.prod, 0, "半分を超えて立つ印は効く番を分けられない");
  assert.deepEqual(sceneGuardsOf({ dict: d2, eff: ["e1"], marks: ["w_mark"], prod }), ["g2", "e2", "e5", "g1", "n1", "g4"], "本番の場面が同じ物を先に・本番で印が立った e3・gm と揺れる gf・合格したことの無い gn・別の場面 gx・g3 は選ばない");
  assert.deepEqual(sceneGuardsOf({ dict: d2, eff: [], prod }), [], "効く問題が無ければ守りも選ばない");
  const reach2 = { SW_W: { mark: "w_mark", eff: ["e1"] }, SW_G: { mark: "core", eff: ["e1", "e2"] } };
  const rs = foundationRows({ dict: d2, reach: reach2, jobs: [], nightlyBase: new Set(), prod, life: { SW_W: "off" } });
  const sw = rs.find((r) => r.sw === "SW_W")!, sg = rs.find((r) => r.sw === "SW_G")!;
  assert.deepEqual([sw.eff, sw.guards, sw.wide?.n, sw.guardSrc, sw.state, sw.handMarks], [["e1", "e2"], ["g2", "g1", "g4"], 6, { job: 0, scene: 3 }, "off", ["w_mark"]], "既定（広げない）: eff は今まで通り・数は出す・守りは効きそうな問題（広げた側）と前の on で入力が同じ n1 を外して同じ場面から");
  assert.deepEqual([sg.state, sg.wide?.src.prod], [null, 0], "一生に無いスイッチは null・ほとんどの番で立つ印は本番の印に使わない");
  const rw = foundationRows({ dict: d2, reach: reach2, jobs: [], nightlyBase: new Set(), prod, wide: true }).find((r) => r.sw === "SW_W")!;
  assert.deepEqual([rw.eff, rw.effN, rw.guards, rw.state], [["e1", "e2", "e3", "gm", "e4", "e5"], 6, ["g2", "g1", "g3", "g4"], undefined], "広げる時: eff が広げた集まり・守りは効く問題の場面（cost と viewing）から回して選ぶ・一生の表を渡さなければ欄なし");
  const jobs2 = [{ label: "w-1", at: "2026-12-20T13:00:00Z", switches: ["SW_W"], only: ["e1"], guards: ["gx"], verdict: null }];
  assert.deepEqual(foundationRows({ dict: d2, reach: reach2, jobs: jobs2, nightlyBase: new Set(), prod }).find((r) => r.sw === "SW_W")!.guards.slice(0, 2), ["gx", "g2"], "前の依頼の guards があれば先に使い、足りない分を同じ場面から");
  assert.deepEqual(foundationRows({ dict: d2, reach: reach2, jobs: [], nightlyBase: new Set(), prod, sceneGuards: false }).find((r) => r.sw === "SW_W")!.guards, [], "EXAM_FOUNDATION_SCENE_GUARDS=off は前の依頼の欄だけ");
  const ml = foundationMorningLines(rs, [], "2026-12-24T00:00:00Z");
  assert.equal(ml[ml.length - 1], "  - 効く問題を広げた数え（本番の印・前の on で入力が変わった・材料の目録）: 2問未満 0／2｜off のスイッチ 1: 2問未満 今 0・広げると 0・守りなし 0");
  assert.deepEqual([foundationWideOn({}), foundationWideOn({ EXAM_FOUNDATION_WIDE: "on" }), foundationSceneGuardsOn({}), foundationSceneGuardsOn({ EXAM_FOUNDATION_SCENE_GUARDS: "off" })], [false, true, true, false]);
  // 晩の組: 基準の無い問題は前の費用を足して選ぶ（payBase）・守りの無い組（minGuard）と on にする候補でないスイッチ（skip）は選ばない
  const mk = (s2: string, effN: number, noBase: string[], guards: string[]) => ({ sw: s2, mark: null, eff: Array.from({ length: effN }, (_, k) => `${s2}-${k}`), guards, effN, guardN: guards.length, noBase, scene: null, last: null, notExam: null });
  const now = Date.parse("2026-12-24T12:00:00Z");
  const cs = [mk("A", 3, ["A-0"], ["g1"]), mk("B", 4, [], []), mk("C", 2, [], ["g2"])];
  assert.deepEqual(autoQueuePicks(cs, () => 0.5, now).map((p) => p.sw), ["B", "C"], "既定は今まで通り（基準なしの A は選ばない）");
  assert.deepEqual(autoQueuePicks(cs, () => 0.5, now, { payBase: true, minGuard: 1, skip: (r) => (r.sw === "C" ? "状態 on" : null) }).map((p) => [p.sw, p.usd, p.baseUsd]), [["A", 5, 1]], "on 4問×0.5×2＝4 と 前 1問×0.5×2＝1");
  // 台本: 試験の回し方の env（LLM_TEST_*・EXAM_*）はスイッチに数えない・--dry は書かない・積まない
  const src = readFileSync(join(__dirname, "..", "..", "build-exam-foundation.ts"), "utf8");
  assert.ok(src.includes("!/^(?:LLM_TEST_|EXAM_)/.test(k)") && src.includes("if (!DRY) writeFileSync") && src.includes('argv.includes("--auto-queue") && !DRY') && src.includes("minGuard: 1"));
  console.log("exam-foundation の守りの場面・広げ・基準の費用 ok");
}

// 2026-12-24 作業員W2（#1587 の足し・統括役 12/24 20時「守りの問題（間違った AIX・個人情報・約束の取りこぼし）を試験の土台に付け」）: 種類ごとの守り
{
  const Q = (id: string, scene: string, x: Record<string, unknown> = {}) => P(id, { scene, last: { pass: true, at: "2026-12-01" }, obsN: 3, passN: 3, ...x });
  const d3 = { v: 1 as const, builtAt: "2026-12-24T00:00:00Z", switches: {} as never,
    problems: { e1: Q("e1", "cost"), e2: Q("e2", "cost"), a1: Q("a1", "cost"), a2: Q("a2", "viewing"), p1: Q("p1", "cost"), b1: Q("b1", "cost", { obsN: 1 }), f1: Q("f1", "cost", { flake: { n: 6, same: 2, share: 0.33, flaky: true } }), n1: Q("n1", "cost", { neverPassed: true }), g1: Q("g1", "cost") } as never };
  const K: Record<string, Array<"aix_wrong" | "pii" | "promise_drop">> = { a1: ["aix_wrong"], a2: ["aix_wrong"], p1: ["promise_drop"], b1: ["aix_wrong", "promise_drop"], f1: ["aix_wrong"], n1: ["aix_wrong"], e2: ["aix_wrong"] };
  const kindsOf = (id: string) => K[id] ?? [];
  // 1問で2つの種類を持つ b1 を先に（観測が少なくても・同じ場面）・個人情報は問題が無い＝lack
  assert.deepEqual(typedGuardsOf({ dict: d3, eff: ["e1", "e2"], kindsOf }), { ids: ["b1"], byKind: { aix_wrong: "b1", promise_drop: "b1" }, lack: ["pii"], otherScene: 0 }, "効く問題 e2 は守りにしない・揺れる f1・合格したことの無い n1 は選ばない");
  assert.deepEqual(typedGuardsOf({ dict: d3, eff: ["e1"], kindsOf, avoid: new Set(["b1"]) }).ids, ["a1", "p1"], "b1 を外すと 同じ場面の a1（viewing の a2 より先）と p1");
  const other = typedGuardsOf({ dict: d3, eff: ["e1", "e2"], kindsOf, avoid: new Set(["b1", "a1", "p1"]) });
  assert.deepEqual([other.ids, other.otherScene, other.lack], [["a2"], 1, ["pii", "promise_drop"]], "同じ場面に無ければ他の場面から・約束の守りが選べなければ lack");
  assert.deepEqual(typedGuardsOf({ dict: d3, eff: [], kindsOf }).ids, [], "効く問題が無ければ選ばない");
  // 土台の行: 種類の守りを先頭に・元の数・選べなかった種類。渡さない・止めた時は今まで通り
  const reach3 = { SW_T: { mark: "t_mark", eff: ["e1"] } };
  const rt = foundationRows({ dict: d3, reach: reach3, jobs: [{ label: "t-1", at: "2026-12-20T13:00:00Z", switches: ["SW_T"], only: ["e1"], guards: ["g1", "b1"], verdict: null }], nightlyBase: new Set(), kindsOf }).find((r) => r.sw === "SW_T")!;
  assert.deepEqual([rt.guards.slice(0, 2), rt.guardSrc, rt.guardKinds, rt.guardKindLack], [["b1", "g1"], { job: 1, scene: rt.guardSrc!.scene, typed: 1 }, { aix_wrong: "b1", promise_drop: "b1" }, ["pii"]], "種類の守り b1 が先・前の依頼の g1 は b1 と重ねない");
  const rOff = foundationRows({ dict: d3, reach: reach3, jobs: [], nightlyBase: new Set(), kindsOf, typedGuards: false }).find((r) => r.sw === "SW_T")!;
  assert.deepEqual([rOff.guardKinds, rOff.guardSrc?.typed], [undefined, undefined], "EXAM_FOUNDATION_TYPED_GUARDS=off は今まで通り");
  assert.equal(foundationRows({ dict: d3, reach: reach3, jobs: [], nightlyBase: new Set() }).find((r) => r.sw === "SW_T")!.guardKinds, undefined, "kindsOf を渡さなければ今まで通り");
  // 朝の1行: 効く問題が2問以上のスイッチで そろった数と選べない種類
  const r2 = { ...rt, effN: 2 };
  const ml = foundationMorningLines([r2], [], "2026-12-24T00:00:00Z");
  assert.ok(ml.includes("  - 守りの種類（間違った AIX・個人情報・約束の取りこぼし）: 効く問題が2問以上のスイッチ 1 のうち 選べる種類がそろった 1｜どのスイッチでも選べない 個人情報（問題が無い＝作る・決めるのは統括役）｜よく使う守り b1 1"), ml.join("\n"));
  // 数え: どの行でも選べない種類（問題が無い）と一部の行で選べない種類を分ける
  assert.deepEqual(guardKindSummary([{ guardKinds: { aix_wrong: "a" }, guardKindLack: ["pii", "promise_drop"] }, { guardKinds: { aix_wrong: "a", promise_drop: "p" }, guardKindLack: ["pii"] }, {}]), { noneAnywhere: ["pii"], partial: [["promise_drop", 1]], complete: 1 });
  assert.deepEqual(guardKindSummary([]), { noneAnywhere: [], partial: [], complete: 0 });
  // 台本: 問題の札から種類を作って渡す・exam-foundation.json に種類ごとの問題の数
  const src = readFileSync(join(__dirname, "..", "..", "build-exam-foundation.ts"), "utf8");
  assert.ok(src.includes("guardKindIndex(") && src.includes("kindsOf: (id: string) =>") && src.includes("guardKindCounts: guardIx?.counts ?? null"));
  console.log("exam-foundation の種類ごとの守り ok");
}
