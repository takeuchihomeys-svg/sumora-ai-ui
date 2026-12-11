// 実行: npx tsx scripts/lib/__tests__/off-backlog.test.ts
import assert from "node:assert/strict";
import { classifyOff, leafKeyOf, leafMissOf, leafOfTurn, worthOrderOff, hasName, nightProposal, offHeadline, proposalToNightPlan, recordOnlyLine, shadowStageLine, stopReasonOf, type OffCtx, type OffRow } from "../off-backlog";

let ok = 0;
const t = (name: string, fn: () => void) => { fn(); ok++; void name; };

const row = (p: Partial<OffRow>): OffRow => ({ id: 1, title: "t", switch_name: "X_SW", stage: "built_off", exam_result: null, blocker: null, next_step: null, priority: 0, ...p });
const off = new Map([["q1", { pass: 0, n: 3 }], ["q2", { pass: 3, n: 3 }]]) as unknown as OffCtx["off"];
const ctx = (p: Partial<OffCtx> = {}): OffCtx => ({ isOn: () => false, recordOnlyInCode: () => false, markOf: () => null, effOf: () => ["q1", "q2"], off, spec: [{ id: "q1", type: "a", source: "竹内さんの番" }, { id: "q2", type: "a", source: "竹内さんの番" }], ...p });

t("名前の境目", () => { assert.equal(hasName("env.PROMISE_KIND_WIDE2 ?? ''", "PROMISE_KIND_WIDE"), false); assert.equal(hasName("PROMISE_KIND_WIDE=on", "PROMISE_KIND_WIDE"), true); });
// 実物の行（12/07 の初回で取り違えた形）
t("shadow＝記録だけ は記録だけではない", () => {
  assert.equal(recordOnlyLine("//   BRAIN_RECHECK: off／shadow（既定・読み直すはずの番と回数の上限を記録だけ・呼ばない＝費用0）／on（呼ぶ）"), false);
  assert.equal(shadowStageLine("//   BRAIN_RECHECK: off／shadow（既定・読み直すはずの番と回数の上限を記録だけ・呼ばない＝費用0）／on（呼ぶ）"), true);
  assert.equal(recordOnlyLine("// 要否の判定（既定は影の運用＝記録だけ・FINAL_CHECK_GATE=on で省く）"), false);
  assert.equal(shadowStageLine("// 要否の判定（既定は影の運用＝記録だけ・FINAL_CHECK_GATE=on で省く）"), true);
  assert.equal(shadowStageLine("//   記録だけ（判断は変えない）。TURN_READ=log|on（既定 off）"), true);
  assert.equal(recordOnlyLine("/** ブレインに渡した確かめる順番の型（CHECK_ORDER_GUIDE=on の時だけ・記録だけ） */"), true);
  // 12/11: 12/10 夜の一括の台帳の行の次の一手（問いの形）は記録だけではない（97件の取り違え）
  assert.equal(recordOnlyLine("UNSCORED_WISH_LINE: … 【12/10 夜の一括で足した・振り分け前（試験が要るか・記録だけかを持ち主が決める）】"), false);
});
t("止める理由", () => {
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 2・効いた 1", blocker: null, next_step: null }), "試験で悪化あり");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 0", blocker: "竹内さんの決め待ち", next_step: null }), "竹内さん待ち");
  assert.equal(stopReasonOf({ stage: "built_off", exam_result: "悪化 0・効いた 2", blocker: null, next_step: null }), null);
});
t("分けの順", () => {
  assert.equal(classifyOff(row({ switch_name: null }), ctx()).kind, "no_switch");
  assert.equal(classifyOff(row({}), ctx({ isOn: () => true })).kind, "already_on");
  assert.equal(classifyOff(row({ exam_result: "悪化 1" }), ctx({ recordOnlyInCode: () => true })).kind, "stop");
  assert.equal(classifyOff(row({}), ctx({ recordOnlyInCode: () => true, markOf: () => "m" })).kind, "record_only");
  assert.equal(classifyOff(row({}), ctx({ markOf: () => "m" })).kind, "shadow");
  assert.equal(classifyOff(row({}), ctx({ shadowStageInCode: () => true })).kind, "shadow");
  assert.equal(classifyOff(row({ next_step: "shadow で記録だけ見る" }), ctx()).kind, "needs_exam");
  const v = classifyOff(row({}), ctx());
  assert.equal(v.kind, "needs_exam"); assert.equal(v.room, 1); assert.ok(v.worth > 0);
});
t("晩の口: 余地0・当て先なしは積まない・上限で止める・on にしない", () => {
  const vs = [
    classifyOff(row({ id: 1, switch_name: "A_SW" }), ctx()),
    classifyOff(row({ id: 2, switch_name: "B_SW" }), ctx({ effOf: () => ["q2"] })),
    classifyOff(row({ id: 3, switch_name: "C_SW" }), ctx({ effOf: () => [] })),
    classifyOff(row({ id: 4, switch_name: "D_SW" }), ctx({ recordOnlyInCode: () => true })),
    classifyOff(row({ id: 5, switch_name: "E_SW" }), ctx({ markOf: () => "e" })),
  ];
  const p = nightProposal(vs, { day: "2026-12-07", capUsd: 8 });
  assert.deepEqual(p.exams.map((e) => e.switch), ["A_SW"]);
  assert.deepEqual(p.shadow.map((s) => [s.switch, s.stage]), [["D_SW", "yuma"], ["E_SW", "shadow"]]);
  assert.equal(p.skipped.length, 2);
  const zero = nightProposal(vs, { day: "2026-12-07", capUsd: 0.0001 });
  assert.equal(zero.exams.length, 0);
  const plan = proposalToNightPlan(p, "2026-12-07");
  assert.ok(plan.items[0].args.includes("--switch=A_SW"));
  assert.ok(!plan.items[0].args.some((a) => /force|WORTH_GATE/.test(a)));
});
t("先頭の1行", () => {
  assert.match(offHeadline({ remaining: 190, yesterday: 194, onLastNight: 3, queuedTonight: 5 }), /off 残り 190（前日 -4）・昨夜 on にした 3・今夜積んだ 5/);
  assert.match(offHeadline({ remaining: 194, yesterday: null, onLastNight: 0, queuedTonight: 0 }), /前日の数なし/);
});
t("葉と本番の外れ・受け持ち表", () => {
  assert.equal(leafKeyOf({ node: "estimate", branch: "considering", sub1: null }), "estimate > considering");
  const rp = [{ conv: "abcdefgh-1", at: "2026-12-01T10:30:00Z", node: "viewing_scheduled" }, { conv: "abcdefgh-1", at: "2026-12-03T10:30:00Z", node: "estimate" }];
  assert.equal(leafOfTurn("abcdefgh", "2026-12-01T10:00:00Z", rp), "viewing_scheduled");
  assert.equal(leafOfTurn("abcdefgh", "2026-12-01T11:00:00Z", rp), null);
  const m = leafMissOf([{ source: "line_watch_miss", what: "本番の外れ estimate", count: 4 }, { source: "line_watch_miss", what: "細かくできる葉 estimate", count: 1 }, { source: "shadow_farther", what: "x", count: 9 }]);
  assert.equal(m.get("estimate"), 5); assert.equal(m.size, 1);
  const a = classifyOff(row({ id: 1, switch_name: "A_SW" }), ctx({ leavesOf: () => ["estimate"], leafMiss: m }));
  const b = classifyOff(row({ id: 2, switch_name: "B_SW" }), ctx({ leavesOf: () => ["pickup"], leafMiss: m, effOf: () => ["q1", "q1b"] }));
  assert.equal(a.prodMiss, 5); assert.equal(b.prodMiss, 0);
  assert.deepEqual([b, a].sort(worthOrderOff).map((v) => v.row.id), [1, 2]);
  const c = classifyOff(row({ id: 3, switch_name: "C_SW" }), ctx({ markOf: () => "c", inTable: () => false }));
  const p = nightProposal([c], { day: "2026-12-07" });
  assert.equal(p.shadow.length, 0); assert.deepEqual(p.tableFirst.map((x) => x.switch), ["C_SW"]);
});
t("目で確かめた分けが先", () => {
  assert.equal(classifyOff(row({ switch_name: "L_SW" }), ctx({ recordOnlyInCode: () => true, verified: { L_SW: { kind: "shadow", why: "文が変わる" } } })).kind, "shadow");
});
console.log(`off-backlog ok ${ok}`);
