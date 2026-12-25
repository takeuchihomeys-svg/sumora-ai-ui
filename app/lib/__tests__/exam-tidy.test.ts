// 試験の整理整頓の物差し — 2026-12-26 統括役（柱9 #1785 の子 #1787・KB 80941503）
// 実行: npx tsx app/lib/__tests__/exam-tidy.test.ts
import {
  EXAM_TIDY_LINES, examLinkCounts, examTidyCountsOf, examTidyReds, goldLinkedOf, isTscLabel, labelMatches, retiredWatchOf,
  sameTurnTypeGroups, sharePct, type ExamProblemLite, type ExamTidyCounts,
} from "../exam-tidy";

let passed = 0, failed = 0;
const it = (name: string, fn: () => void) => { try { fn(); passed++; console.log(`  ✓ ${name}`); } catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); } };
const eq = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)} but got ${JSON.stringify(a)}`); };
const ok = (c: unknown, m = "") => { if (!c) throw new Error("assert " + m); };

// 作り物の会話の id（本番の会話ではない）
const C1 = "00000000-aaaa-4bbb-8ccc-000000000001", C2 = "00000000-aaaa-4bbb-8ccc-000000000002";
const NOW = Date.parse("2026-12-26T00:00:00Z");

console.log("exam-tidy");
it("試す決めの欄: 頭8字の決めを1つ以上持つ問題だけ・空や null や従業員の番は数えない", () => {
  const ps: ExamProblemLite[] = [
    { id: "q014", decisions: [{ kb: "0f475703" }, { kb: "cf241dbd" }] },
    { id: "q039", decisions: [] },
    { id: "q040", decisions: [null, { kb: "" }] },
    { id: "q041" },
    { id: "q900", writer: "employee", decisions: [{ kb: "d5c33e6e" }] },
  ];
  eq(goldLinkedOf(ps), { problems: 4, linked: 1 });
});
it("退役の見張りの結果: 2日以内なら見直し待ちの数をそのまま・例は決めごとの問題の id", () => {
  const j = { at: "2026-12-25T18:39:13.094Z", counts: { problems: 658, holding: 7, reviewed: 30 },
    reviews: [{ kb: "5aa28356", by: "cf241dbd", problems: [{ id: "q014", via: ["文の id"] }, { id: "q120" }] }, { kb: "061d883d", by: "a92080dd", problems: [{ id: "q554", via: ["決めが名指し"] }] }] };
  eq(retiredWatchOf(j, NOW), { pending: 7, ageDays: 0, reviewed: 30, examples: [{ kb: "5aa28356", by: "cf241dbd", problems: ["q014", "q120"] }, { kb: "061d883d", by: "a92080dd", problems: ["q554"] }] });
});
it("退役の見張りの結果: 古い（3日前）なら見直し待ちは null（古い 0 を信じない）・無い／形が違うなら古さも null", () => {
  eq(retiredWatchOf({ at: "2026-12-22T23:00:00Z", counts: { holding: 0 } }, NOW).pending, null);
  eq(retiredWatchOf({ at: "2026-12-22T23:00:00Z", counts: { holding: 0 } }, NOW).ageDays, 3);
  eq(retiredWatchOf(null, NOW), { pending: null, ageDays: null, reviewed: null, examples: [] });
  eq(retiredWatchOf({ at: "x", counts: { holding: 1 } }, NOW).ageDays, null);
  eq(retiredWatchOf({ at: "2026-12-25T00:00:00Z", counts: { holding: "7" } }, NOW).pending, null);
});
it("同じ番の重なりは 同じ会話・同じ時刻・同じ型 だけ（型が違うのはわざと分けた物）", () => {
  const at = "2026-12-01T01:00:00Z";
  const ps: ExamProblemLite[] = [
    { id: "q801", conv: C1, at, type: "AIXの種類" }, { id: "q802", conv: C1, at, type: "AIXの種類" },          // 重なり（同じ会話・時刻・型・入力）
    { id: "q200", conv: C2, at, type: "具体に答える" }, { id: "q626", conv: C2, at, type: "条件の欄が増えた時の守り" }, // 型が違う＝数えない
    { id: "q700", conv: C1, at: "2026-12-01T01:00:01Z", type: "AIXの種類" },                                   // 時刻が違う
    { id: "q701", conv: C1, at, type: "AIXの種類", writer: "employee" },                                       // 従業員の番は外す
    { id: "q702", conv: null, at, type: "AIXの種類" },                                                         // 会話が無い
  ];
  eq(sameTurnTypeGroups(ps), [["q801", "q802"]]);
});
it("同じ番・同じ型でも入力が違う写し（条件の行を pcAssume で置いた q595 の形）は重なりにしない・入力も同じなら重なり", () => {
  const at = "2026-12-10T04:32:45.122Z";
  const ps: ExamProblemLite[] = [
    { id: "q591", conv: C1, at, type: "AIXの種類" },
    { id: "q595", conv: C1, at, type: "AIXの種類", pcAssume: { desired_area: "作り物の区", floor_plan: "1LDK" } }, // 12/26 3時に重なりと数えた読み違いの形
    { id: "q900", conv: C2, at, type: "画像", afterOurs: true },
    { id: "q901", conv: C2, at, type: "画像", afterOurs: true },                                                 // 入力も同じ＝重なり
  ];
  eq(sameTurnTypeGroups(ps), [["q900", "q901"]]);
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
const base: ExamTidyCounts = { problems: 10, goldLinkedShare: 0, retiredPending: 0, retiredWatchAgeDays: 0, sameTurnType: 0, runsUnlinkedShare: 0, labelsNoRunShare: 0 };
it("赤: 12/26 3時の形（見直し待ち 7・同じ番 1・辿れない 99%・記録の無い札 74%）は4つとも赤", () => {
  const c = { ...base, problems: 641, goldLinkedShare: 18.1, retiredPending: 7, sameTurnType: 1, runsUnlinkedShare: 99.3, labelsNoRunShare: 74.1 };
  eq(examTidyReds(c).map((r) => r.key), ["exam_gold_retired", "exam_same_turn_type", "exam_runs_unlinked_share", "exam_labels_no_run_share"]);
});
it("赤: 線の内なら 0・分母 0 の null は赤にしない・結んだ割合には線が無い", () => {
  eq(examTidyReds({ ...base, runsUnlinkedShare: EXAM_TIDY_LINES.runsUnlinkedShare, labelsNoRunShare: 10, retiredWatchAgeDays: EXAM_TIDY_LINES.retiredWatchAgeDays }), []);
  eq(examTidyReds({ ...base, problems: 0, goldLinkedShare: null, runsUnlinkedShare: null, labelsNoRunShare: null }), []);
});
it("赤: 見張りの結果が無い・3日回っていないのは赤（見直し待ち 0 に見えても信じない）", () => {
  eq(examTidyReds({ ...base, retiredPending: null, retiredWatchAgeDays: null }).map((r) => r.key), ["exam_retired_watch_missing"]);
  eq(examTidyReds({ ...base, retiredPending: null, retiredWatchAgeDays: 3 }).map((r) => `${r.key}:${r.value}`), ["exam_retired_watch_age:3"]);
});
it("数の組み立て: 割合は小数1桁・分母 0 は null・見張りの数はそのまま", () => {
  eq(sharePct(1, 3), 33.3);
  eq(sharePct(0, 0), null);
  const c = examTidyCountsOf({ problems: 4, linked: 1 }, { pending: 2, ageDays: 1, reviewed: 5, examples: [] }, [["q2", "q3"]],
    { runs: 0, runsLinked: 0, labels: 4, labelsWithRun: 1, unlinkedExamples: [], noRunExamples: [] });
  eq(c, { problems: 4, goldLinkedShare: 25, retiredPending: 2, retiredWatchAgeDays: 1, sameTurnType: 1, runsUnlinkedShare: null, labelsNoRunShare: 75 });
});

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
