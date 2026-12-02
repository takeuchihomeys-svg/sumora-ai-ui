// 2026-12-02 作業員L 2代目（on にならなかったスイッチの細分化）
// 実行: npx tsx scripts/lib/__tests__/not-on-subdivide.test.ts
import assert from "node:assert/strict";
import { groupKindOf, isExamGroup, passOf, effectOf, switchReasonOf, flakySuspectsOf, planDraftOf, notOnGapsOf, ledgerReasonsOf, notOnMorningLines, type ExamGroup } from "../not-on-subdivide";

// 組の判定（12/01 の晩の実物の判定の文の頭）
assert.equal(groupKindOf({ verdict: "確かな悪化0（比べた 5/5問）・使い回し…" }), "ok0");
assert.equal(groupKindOf({ verdict: "確かな悪化 2（q341 合格 前 1/1 → 今 0/1…）", worse: 2 }), "worse");
assert.equal(groupKindOf({ verdict: "比べた問題が少ない（両方で解いた 4/6問・悪化0とは言わない…）" }), "unusable");
assert.equal(groupKindOf({ verdict: "比べられない（基準の回が無い・両方で解いた 0/3問…）" }), "unusable");
assert.ok(isExamGroup({ verdict: "確かな悪化0（…）" })); assert.ok(!isExamGroup({ verdict: "tsc 0（リモート）" }), "tsc の組は外す");
assert.deepEqual(passOf("5→4"), { before: 5, now: 4 }); assert.equal(passOf(""), null);
console.log("not-on-subdivide 組 ok 8");

const G = (o: Partial<ExamGroup> & { label: string }): ExamGroup => ({ switch: "SW", owner: "作業員A", at: "2026-12-01T17:00:00Z", only: "q1,q2,q3", guards: ["q3"], repeat: 2, env: { SW: "on", EXAM_STOP_EARLY: "off" }, verdict: "確かな悪化0（…）", worse: 0, better: 0, pass: "2→2", ...o });
assert.equal(effectOf(G({ label: "a", better: 1 })), "effect");
assert.equal(effectOf(G({ label: "a", pass: "3→3" })), "no_room", "前から全部合格");
assert.equal(effectOf(G({ label: "a", pass: "2→2" })), "no_effect");
assert.equal(effectOf(G({ label: "a", pass: "2→3" })), "effect");
console.log("not-on-subdivide 効き ok 4");

// スイッチの理由（上ほど先）
const worse = G({ label: "w", verdict: "確かな悪化 1（q1 …）", worse: 1, worseSure: [{ id: "q1" }] });
const unus = G({ label: "u", verdict: "比べた問題が少ない（…）" });
let v = switchReasonOf("SW", [worse, unus, G({ label: "o", better: 1 })], [worse, unus]);
assert.equal(v.reason, "worse"); assert.deepEqual(v.worseIds, ["q1"]); assert.ok(v.next.includes("--repeat=3"));
assert.equal(switchReasonOf("SW", [unus], [unus]).reason, "uncomparable");
assert.equal(switchReasonOf("SW", [G({ label: "o", pass: "3→3" })], [G({ label: "o", pass: "3→3" })]).reason, "no_room");
assert.equal(switchReasonOf("SW", [G({ label: "o" })], [G({ label: "o" })]).reason, "no_effect");
v = switchReasonOf("SW", [G({ label: "o", better: 1 })], [G({ label: "o", better: 1 })]);
assert.equal(v.reason, "claude_unchecked");
const cl = G({ label: "c", env: { SW: "on", LLM_TEST_FINAL_CLAUDE: "1" }, pass: "2→2" });
v = switchReasonOf("SW", [G({ label: "o", better: 1 })], [G({ label: "o", better: 1 }), cl]);
assert.equal(v.reason, "auto_on", "悪化0・効きあり（過去の組も）・Claude 通過の3つ"); assert.deepEqual(v.claudeGroups, ["c"]);
console.log("not-on-subdivide 理由 ok 9");

// 揺れの疑い: 同じ問題が別の2組で悪化（12/01 の q415 の形（q415 は正解が変わったので q499 で））
const f = flakySuspectsOf([
  G({ label: "x1", switch: "A", verdict: "確かな悪化 2（…）", worse: 2, worseSure: [{ id: "q499" }, { id: "q341" }] }),
  G({ label: "x2", switch: "B", verdict: "確かな悪化 1（…）", worse: 1, worseSure: [{ id: "q499" }] }),
  G({ label: "old", switch: "B", at: "2026-11-01T00:00:00Z", verdict: "確かな悪化 1（…）", worse: 1, worseSure: [{ id: "q341" }] }),
], 2, { sinceMs: Date.parse("2026-11-20T00:00:00Z") });
assert.deepEqual(f, [{ id: "q499", groups: ["x1", "x2"], switches: ["A", "B"] }], "14日より前の組は見ない");
console.log("not-on-subdivide 揺れ ok 1");

// 翌晩の積む案（night-plan の形）
const used = new Set<string>();
const d1 = planDraftOf(switchReasonOf("CONTRACT_TERMS_ALL_SENT", [worse], [worse]), [worse], "2026-12-02", used)!;
assert.equal(d1.label, "n-ctas-r3-1202");
assert.ok(d1.args.includes("--repeat=3") && d1.args.includes("--only=q1,q3") && d1.args.includes("--guards=q3"));
assert.ok(!d1.args.some((a) => a.startsWith("--label=") || a === "--force"), "night-plan は --label・--force を断る");
const d2 = planDraftOf(switchReasonOf("CONTRACT_TERMS_AFTER_SIGN", [worse], [worse]), [worse], "2026-12-02", used)!;
assert.equal(d2.label, "n-ctas-r3-1202-2", "頭文字が同じ時は -2");
const dc = planDraftOf(switchReasonOf("SW", [G({ label: "o", better: 1 })], [G({ label: "o", better: 1 })]), [G({ label: "o", better: 1 })], "2026-12-02")!;
assert.ok(dc.args.some((a) => a === "--env=SW=on,EXAM_STOP_EARLY=off,LLM_TEST_FINAL_CLAUDE=1"));
assert.ok(planDraftOf(switchReasonOf("SW", [G({ label: "o" })], [G({ label: "o" })]), [G({ label: "o" })], "2026-12-02") === null, "効き無しは案でなく穴");
console.log("not-on-subdivide 案 ok 6");

// 穴・台帳・朝の1枚
const vs = [switchReasonOf("NE", [G({ label: "o", switch: "NE" })], [G({ label: "o", switch: "NE" })]), switchReasonOf("SW", [worse], [worse])];
const gaps = notOnGapsOf(vs, f, "2026-12-02");
assert.deepEqual(gaps.map((g) => [g.what, g.cause]), [["効き無し: NE", "material"], ["問題の揺れの疑い: q499", "counting"]]);
assert.equal(gaps[0].fixSwitch, "NE");
const led = ledgerReasonsOf([{ id: 1, switch_name: "SW", days: 9 }, { id: 2, switch_name: "ZZ", days: 12 }, { id: 3, switch_name: null, days: 30 }], vs, [worse]);
assert.deepEqual(led.map((r) => r.reason), ["worse", "no_exam", "no_switch"]);
const ml = notOnMorningLines(vs, { ok0: 1, worse: 1, unusable: 0 }, f, led);
assert.ok(ml[0].includes("悪化0 1・悪化 1・判断に使えない 0") && ml[0].includes("悪化 1・効き無し 1"));
assert.ok(ml.some((l) => l.includes("q499（2組）"))); assert.ok(ml.some((l) => l.includes("台帳の off の行 3")));
console.log("not-on-subdivide 穴・台帳・朝 ok 6");
import { notOnMorningDue } from "../not-on-subdivide";
{
  const jst = (s: string) => Date.parse(`${s}+09:00`);
  assert.deepEqual(notOnMorningDue(null, jst("2026-12-03T05:00:00"), { queueEmpty: true, selfImproveDue: false }), { due: true, key: "2026-12-02" }, "列が空になった朝＝前の晩の分");
  assert.equal(notOnMorningDue(null, jst("2026-12-03T05:00:00"), { queueEmpty: false, selfImproveDue: false }).due, false, "まだ組が流れている");
  assert.equal(notOnMorningDue(null, jst("2026-12-03T06:30:00"), { queueEmpty: false, selfImproveDue: true }).due, true, "self-improve の直前");
  assert.equal(notOnMorningDue(null, jst("2026-12-03T07:10:00"), { queueEmpty: false, selfImproveDue: false }).due, true, "7時台");
  assert.equal(notOnMorningDue({ key: "2026-12-02", complete: false }, jst("2026-12-03T07:40:00"), { queueEmpty: true, selfImproveDue: false }).due, true, "途中で流した回は列が空になったらもう1回");
  assert.equal(notOnMorningDue({ key: "2026-12-02", complete: true }, jst("2026-12-03T07:40:00"), { queueEmpty: true, selfImproveDue: false }).due, false, "同じ晩は1回");
  assert.equal(notOnMorningDue(null, jst("2026-12-03T10:00:00"), { queueEmpty: true, selfImproveDue: true }).due, false, "昼は流さない");
  assert.equal(notOnMorningDue(null, jst("2026-12-03T05:00:00"), { queueEmpty: true, selfImproveDue: false }, { EXAM_NOT_ON_MORNING: "off" }).due, false);
  console.log("not-on-subdivide 朝の回 ok 8");
}
