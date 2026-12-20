// 2026-11-24 夜 作業員A（台帳 #683 の広げ）: 回す問題の最小の組（scripts/lib/exam-select.ts）
// 実行: npx tsx scripts/lib/__tests__/exam-select.test.ts（env 不要・全 OK で exit 0）
import { selectMinimal, sameConclusion } from "../exam-select";
import { learnReach, mergeLearned, learnedSwitchRow, markZeroOf, isMarkZero, type LearnedReachFile } from "../exam-learned-reach";

let passed = 0, failed = 0;
function t(name: string, cond: boolean, extra?: unknown) {
  if (cond) { passed++; console.log("  OK  " + name); } else { failed++; console.log("  NG  " + name + (extra !== undefined ? "  " + JSON.stringify(extra).slice(0, 300) : "")); }
}
const table = { SW: { needs: ["line_tasks"] }, ALL: { needs: ["x"], promptAll: true } };
const prior = new Map<string, Record<string, number>>([["q1", { line_tasks: 2 }], ["q2", { line_tasks: 0 }], ["q3", {}], ["q4", {}], ["q5", {}]]);
const off = new Map([["q2", { pass: 0, n: 3 }], ["q3", { pass: 3, n: 3 }], ["q4", { pass: 4, n: 4 }], ["q5", { pass: 2, n: 3 }]]);
const s = selectMinimal({ ids: ["q1", "q2", "q3", "q4", "q5", "q6"], onSwitches: ["SW"], prior, off, table, stage: "brain" });
const why = Object.fromEntries(s.keep.map((k) => [k.id, k.why]));
t("材料ありは残す（効く欄つき）", why.q1 === "材料あり" && s.keep.find((k) => k.id === "q1")?.note === "line_tasks");
t("材料0でも今の off で外れは残す（余地）", why.q2 === "今の off で外れ（余地）");
t("前の回が無い問題は残す（材料が分からない）", why.q6 === "前の回が無い（材料が分からない）");
t("守りは off で安定して合格の問題から1問（id 順）", why.q3 === "守り（off で安定して合格）" && !why.q4);
t("選ばなかった問題の理由を数える（守りの2問目）・揺れは落とさない", s.dropCounts["材料0・off で合格（守りは1問で足りる）"] === 1 && why.q5 === "off で揺れ（落とさない）", s.dropCounts);
t("費用: 全部と選んだ組", s.usdAll === 0.96 && s.usdKeep === 0.8 && s.narrowed);
const w = selectMinimal({ ids: ["q3", "q4"], onSwitches: ["SW"], prior, off, table, stage: "brain", weightOf: (id) => (id === "q4" ? 0.5 : 0.1) });
t("守りは型の重みの高い方を先に", w.keep.some((k) => k.id === "q4") && !w.keep.some((k) => k.id === "q3"));
const u = selectMinimal({ ids: ["q1", "q3"], onSwitches: ["NOPE"], prior, off, table, stage: "brain" });
t("効く欄が表に無いスイッチは絞らない（全部を回す）", !u.narrowed && u.keep.length === 2);
const pa = selectMinimal({ ids: ["q1", "q3"], onSwitches: ["ALL"], prior, off, table, stage: "brain" });
t("指示文が全問に入るスイッチも絞らない", !pa.narrowed);
t("同じ結論: 悪化・改善の問題が選んだ組に全部入る", sameConclusion(s, { worse: ["q1"], better: ["q2"] }).same && !sameConclusion(s, { worse: ["q4"], better: [] }).same && sameConclusion(s, { worse: ["q4"], better: [] }).missedWorse[0] === "q4");

// 11/25 夜: 前の on の回から覚える表
const L = learnReach([
  { id: "a", inputSame: true, inputDiff: { calls: 3, pinned: 3, changed: [] } },
  { id: "a", inputSame: true, inputDiff: { calls: 3, pinned: 3, changed: [] } },
  { id: "b", inputSame: false, inputDiff: { calls: 3, pinned: 2, changed: ["brain_full"] } },
  { id: "c", inputSame: false, inputDiff: { calls: 3, pinned: 2, changed: ["判定"] } },
  { id: "d", inputSame: false, inputDiff: { calls: 3, pinned: 0, changed: ["brain_full"] } },
  { id: "e", inputSame: true, inputDiff: { calls: 3, pinned: 3, changed: [] }, brain: { material_marks: { mk: 5 } } },
], ["mk"]);
t("覚え: 全部同じ入力＝none・判定以外が変わった＝hit・判定だけ／控えなし＝unknown・印が立った＝hit", L.get("a") === "none" && L.get("b") === "hit" && L.get("c") === "unknown" && L.get("d") === "unknown" && L.get("e") === "hit", [...L]);
t("合わせ: どれか hit＝hit・全部 none＝none", mergeLearned([L, new Map([["a", "hit" as const]])], "a") === "hit" && mergeLearned([L], "a") === "none" && mergeLearned([], "a") === "unknown");
const sl = selectMinimal({ ids: ["a", "b", "c"], onSwitches: ["NOPE"], prior, off, table, stage: "brain", learned: (id) => L.get(id) ?? "unknown" });
t("覚えた表: 効かなかった問題だけ落とす", sl.narrowed && sl.drop.map((d) => d.id).join() === "a" && sl.keep.length === 2);
// 2026-12-09 作業員L2（#683・EXAM_SELECT_BY_MARK）: 前の on の回で印が0・off で安定して合格の問題だけ落とす
{
  const runs: Parameters<typeof learnedSwitchRow>[0] = [{ t: 1, rows: [{ id: "m1", brain: { material_marks: { pref_map_material: 1 } } }, { id: "m2", brain: { material_marks: {} } }, { id: "m3", brain: { material_marks: {} } }, { id: "m4", brain: { material_marks: {} } }] }, { t: 2, rows: [{ id: "m2", brain: { material_marks: { other: 2 } } }] }];
  const row = learnedSwitchRow(runs, ["pref_map_material"]);
  t("印の欄を覚えた表に残す", JSON.stringify(row.marks) === JSON.stringify(["pref_map_material"]));
  t("印が立った問題は印0でない・どの行でも0の問題は印0", !isMarkZero(row, "m1") && isMarkZero(row, "m2") && isMarkZero(row, "m3"));
  t("前の回に無い問題は印0にしない", !isMarkZero(row, "m9"));
  t("印の欄が無いスイッチは印0にしない", !isMarkZero(learnedSwitchRow(runs, []), "m2"));
  const file: LearnedReachFile = { v: 1, at: "", days: 60, switches: { NEW_SW: row, OTHER: learnedSwitchRow(runs, []) } };
  t("複数のスイッチは全部が印0の時だけ", markZeroOf(file, ["NEW_SW"])("m2") && !markZeroOf(file, ["NEW_SW", "OTHER"])("m2") && !markZeroOf(null, ["NEW_SW"])("m2"));
  const offM = new Map([["m2", { pass: 3, n: 3 }], ["m3", { pass: 2, n: 3 }], ["m1", { pass: 3, n: 3 }]]);
  const sel = selectMinimal({ ids: ["m1", "m2", "m3", "m4"], onSwitches: ["NEW_SW"], prior: new Map(), off: offM, table: {}, stage: "brain", learned: () => "hit", markZero: markZeroOf(file, ["NEW_SW"]) });
  t("印0・off で安定して合格（m2）だけ落とす・揺れ（m3）と off の答えが無い（m4）と印あり（m1）は残す", sel.drop.map((d) => d.id).join() === "m2" && sel.drop[0].why === "前の on の回で印が0（材料が届かない）・off で合格" && sel.keep.length === 3, sel);
  const noMark = selectMinimal({ ids: ["m1", "m2", "m3", "m4"], onSwitches: ["NEW_SW"], prior: new Map(), off: offM, table: {}, stage: "brain", learned: () => "hit" });
  t("markZero を渡さない（EXAM_SELECT_BY_MARK=off）は今まで通り落とさない", !noMark.narrowed && noMark.keep.length === 4);
  const off1 = new Map([["m2", { pass: 1, n: 1 }], ["m3", { pass: 0, n: 1 }]]);
  const s2 = selectMinimal({ ids: ["m2", "m3"], onSwitches: ["NEW_SW"], prior: new Map(), off: off1, table: {}, stage: "brain", learned: () => "hit", markZero: markZeroOf(file, ["NEW_SW"]) });
  const s1 = selectMinimal({ ids: ["m2", "m3"], onSwitches: ["NEW_SW"], prior: new Map(), off: off1, table: {}, stage: "brain", learned: () => "hit", markZero: markZeroOf(file, ["NEW_SW"]), markZeroMinOff: 1 });
  t("off の線: 既定2回では off 1回の合格は落とさない・1にゆるめると落とす（外れの m3 は残す）", !s2.narrowed && s1.drop.map((d) => d.id).join() === "m2" && s1.keep.map((k) => k.id).join() === "m3");
}
console.log(`\n${passed} OK / ${failed} NG`);
process.exit(failed ? 1 : 0);
