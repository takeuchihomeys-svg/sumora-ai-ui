// npx tsx scripts/lib/__tests__/exam-foundation.test.ts
import assert from "node:assert/strict";
import { verdictClassOf, foundationRows, problemFlags, autoBaselineIds, foundationMorningLines, autoBaselineOn, autoQueuePicks, autoQueueOn } from "../exam-foundation";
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
const rows = foundationRows({ dict, reach, jobs, nightlyBase: new Set(["q1"]) });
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
