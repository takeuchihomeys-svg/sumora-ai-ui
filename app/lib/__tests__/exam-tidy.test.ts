// 試験の整理整頓の物差し — 2026-12-26 統括役（柱9 #1785 の子 #1787・KB 80941503）
// 実行: npx tsx app/lib/__tests__/exam-tidy.test.ts
import {
  EXAM_TIDY_LINES, examGoldFreshness, examLinkCounts, examTidyCountsOf, examTidyReds, id8Of, id8sMentioned, isTscLabel, kbIdsOfProblems,
  labelMatches, sameTurnTypeGroups, sharePct, type ExamProblemLite,
} from "../exam-tidy";

let passed = 0, failed = 0;
const it = (name: string, fn: () => void) => { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); } };
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const ok = (c: unknown, m = "") => { if (!c) throw new Error("assert " + m); };

// 作り物の会話の id（本番の会話ではない）
const C1 = "00000000-aaaa-4bbb-8ccc-000000000001", C2 = "00000000-aaaa-4bbb-8ccc-000000000002";
// 名簿: 現行 cf241dbd・0f475703／退役 5aa28356・d5c33e6e（12/26 の本当の退役の id8 と同じ形）
const KB = new Map<string, boolean>([["cf241dbd", true], ["0f475703", true], ["5aa28356", false], ["d5c33e6e", false]]);

console.log("exam-tidy");
it("id8 は頭8字の小文字・本文の id8 らしい語は16進の8字だけ", () => {
  eq(id8Of("CF241DBD-1234-4abc"), "cf241dbd");
  eq(id8Of(null), "");
  const p: ExamProblemLite = { id: "q1", why: "前の正解は 5aa28356 の記録・sha 1658bdc2b（9字）は語の途中で切れない", basis: { by: "作業員17 0f475703" } };
  eq(id8sMentioned(p).sort(), ["0f475703", "5aa28356"]);
});
it("名簿を引く id8 は 正解の決め・読み直しの印・本文 の全部（重ねない）", () => {
  const ps: ExamProblemLite[] = [
    { id: "q1", decisions: [{ kb: "cf241dbd" }], retiredReviewed: [{ kb: "5aa28356" }], why: "5aa28356 を読み直した" },
    { id: "q2", decisions: [{ kb: "0F475703" }, null], why: "d5c33e6e" },
  ];
  eq(kbIdsOfProblems(ps).sort(), ["0f475703", "5aa28356", "cf241dbd", "d5c33e6e"]);
});
it("正解の鮮度: 現行は結ばれた数だけ・退役は印が無ければ赤の相手・印があれば数えない・従業員の番は外す", () => {
  const ps: ExamProblemLite[] = [
    { id: "q013", decisions: [{ kb: "cf241dbd" }], retiredReviewed: [{ kb: "5aa28356" }], why: "why の 5aa28356 は前の正解の記録" }, // 読み直し済み（12/25 W2 の形）
    { id: "q014", decisions: [{ kb: "0f475703" }], why: "前は 5aa28356 で決めていた" },                                        // 本文だけ退役に触れる・印なし
    { id: "q039", decisions: [{ kb: "d5c33e6e" }] },                                                                             // 正解の決めが退役
    { id: "q100", why: "sha deadbeef は名簿に無い＝設計知見でない" },                                                              // 結ばれていない
    { id: "q900", writer: "employee", decisions: [{ kb: "d5c33e6e" }] },                                                          // 従業員の番＝外す
  ];
  const f = examGoldFreshness(ps, KB);
  eq(f.problems, 4);
  eq(f.linked, 3);
  eq(f.retired, [{ id: "q014", kb: ["5aa28356"], where: "text" }, { id: "q039", kb: ["d5c33e6e"], where: "decisions" }]);
});
it("同じ番の重なりは 同じ会話・同じ時刻・同じ型 だけ（型が違うのはわざと分けた物）", () => {
  const at = "2026-12-01T01:00:00Z";
  const ps: ExamProblemLite[] = [
    { id: "q591", conv: C1, at, type: "AIXの種類" }, { id: "q595", conv: C1, at, type: "AIXの種類" },          // 重なり（12/26 の本物と同じ形）
    { id: "q200", conv: C2, at, type: "具体に答える" }, { id: "q626", conv: C2, at, type: "条件の欄が増えた時の守り" }, // 型が違う＝数えない
    { id: "q700", conv: C1, at: "2026-12-01T01:00:01Z", type: "AIXの種類" },                                   // 時刻が違う
    { id: "q701", conv: C1, at, type: "AIXの種類", writer: "employee" },                                       // 従業員の番は外す
    { id: "q702", conv: null, at, type: "AIXの種類" },                                                         // 会話が無い
  ];
  eq(sameTurnTypeGroups(ps), [["q591", "q595"]]);
});
it("型の点検の札: tsc- で始まる・-tsc で終わる／-tsc2・-tsc- を含む。似た名前は外さない", () => {
  ok(isTscLabel("tsc-w1-near-1658-1226"));
  ok(isTscLabel("merge-1212b-tsc"));
  ok(isTscLabel("w4-aixlink-tsc2"));
  ok(isTscLabel("d-offlog-tsc1"));
  ok(isTscLabel("tsc-base-x"));
  ok(!isTscLabel("night-merge-1224c"));
  ok(!isTscLabel("tscx-1226"));
  ok(!isTscLabel("w1-nt2-off"));
});
it("札の結び: 同じ札か 台帳の札＋「-」で始まる（rt-main-1225-m）。続けて数字の付いた別の札（rt-main-12250）は結ばない", () => {
  ok(labelMatches("rt-main-1225", "rt-main-1225"));
  ok(labelMatches("rt-main-1225-m", "rt-main-1225"));
  ok(!labelMatches("rt-main-12250", "rt-main-1225"));
  ok(!labelMatches("rt-main", "rt-main-1225"));
});
it("つながりの数: 型の点検を外し・同じ札は1つ・辿れない試験と記録の無い札の例を出す", () => {
  const l = examLinkCounts({ recentRuns: ["a-1226-m", "a-1226-a", "a-1226-m", "b-1226", "tsc-x"], recentLabels: ["a-1226", "c-1226", "tsc-y", ""] });
  eq(l, { runs: 3, runsLinked: 2, labels: 2, labelsWithRun: 1, unlinkedExamples: ["b-1226"], noRunExamples: ["c-1226"] });
});
it("つながりの相手は全期間: 注記で動いた行の古い札は古い試験の記録と結ぶ・最近の試験は古い行の札とも結ぶ（12/26 3時の 98% の読み違いの形）", () => {
  const l = examLinkCounts({
    recentRuns: ["n-1225-m"], allRuns: ["n-1225-m", "k1118-on1-m"],
    recentLabels: ["k1118-on1", "w1-nt2-cl"], allLabels: ["k1118-on1", "w1-nt2-cl", "n-1225"],
  });
  eq(l, { runs: 1, runsLinked: 1, labels: 2, labelsWithRun: 1, unlinkedExamples: [], noRunExamples: ["w1-nt2-cl"] });
});
it("赤: 12/26 3時の形（退役に触れる 6・同じ番 1・辿れない 99%・記録の無い札 65%）は4つとも赤", () => {
  const c = { problems: 641, goldLinkedShare: 18.6, goldRetired: 6, sameTurnType: 1, runsUnlinkedShare: 99.3, labelsNoRunShare: 65.5 };
  eq(examTidyReds(c).map((r) => r.key), ["exam_gold_retired", "exam_same_turn_type", "exam_runs_unlinked_share", "exam_labels_no_run_share"]);
});
it("赤: 線の内なら 0・数えていない（分母 0 の null）は赤にしない・結んだ割合には線が無い", () => {
  eq(examTidyReds({ problems: 10, goldLinkedShare: 0, goldRetired: 0, sameTurnType: 0, runsUnlinkedShare: EXAM_TIDY_LINES.runsUnlinkedShare, labelsNoRunShare: 10 }), []);
  eq(examTidyReds({ problems: 0, goldLinkedShare: null, goldRetired: 0, sameTurnType: 0, runsUnlinkedShare: null, labelsNoRunShare: null }), []);
});
it("数の組み立て: 割合は小数1桁・分母 0 は null", () => {
  eq(sharePct(1, 3), 33.3);
  eq(sharePct(0, 0), null);
  const c = examTidyCountsOf({ problems: 4, linked: 1, retired: [{ id: "q1", kb: ["5aa28356"], where: "text" }] }, [["q2", "q3"]],
    { runs: 0, runsLinked: 0, labels: 4, labelsWithRun: 1, unlinkedExamples: [], noRunExamples: [] });
  eq(c, { problems: 4, goldLinkedShare: 25, goldRetired: 1, sameTurnType: 1, runsUnlinkedShare: null, labelsNoRunShare: 75 });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
