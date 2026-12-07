// scripts/lib/__tests__/aix-boundary-draft.test.ts — 7割で決まった組から aix-boundary の表に足す下書き（#688・作業員A・2026-12-01）
import { boundaryDraftsOf, boundaryDraftMd, type PairJson } from "../aix-boundary-draft";
import type { GapTurn } from "../gap-subdivide";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const turn = (id: string, act: string, ours: string): GapTurn => ({ conv: id, act, axes: { ours }, examId: id });
const exam: GapTurn[] = [
  turn("q1", "AIX:property_send", "探す約束"), turn("q2", "AIX:property_send", "探す約束"), turn("q3", "AIX:property_recommendation", "探す約束"),
  turn("q4", "AIX:property_recommendation", "物件を送った"), turn("q5", "AIX:property_recommendation", "物件を送った"),
  turn("q6", "返信", "探す約束"), // 組の外（AIX でない）
];
const pairs: PairJson[] = [
  { pair: "send_vs_recommend", n: 12, nA: 7, plan: { axis: { axis: "ours" }, decidedGroups: [{ value: "探す約束", n: 7, top: "物件ピックアップした", share: 0.86 }] } },
  { pair: "estimate_vs_check", n: 3, nA: 1, plan: { axis: null, decidedGroups: [], needsData: true } },
];
const ds = boundaryDraftsOf(pairs, exam, []);
t("7割で決まった組だけ下書き", ds.length === 1 && ds[0].pair === "send_vs_recommend", ds.map((d) => d.id));
const d = ds[0];
t("表の行（押す側と反対側の鍵）", d.row.aix === "property_send" && d.row.vs === "property_recommendation" && d.row.when.includes("探す約束") && d.row.take.includes("86%"), d.row);
t("効く問題＝同じ値で多数の側", JSON.stringify(d.eff) === JSON.stringify(["q1", "q2"]), d.eff);
t("守り＝違う値で反対側・同じ値の少数側", d.guard.includes("q4") && d.guard.includes("q3") && !d.guard.includes("q1") && !d.guard.includes("q6"), d.guard);
t("当てる条件の欄（BoundaryCtx に足す）", d.ctxField.startsWith("ours（こちらの前の通の種類"), d.ctxField);
t("食い違いなし", d.conflictWith === null);
// 今の表の竹内さんの決めの行と左右が逆 → 食い違い
const ex = [{ id: "pickup_x", aix: "property_recommendation", vs: "property_send", when: "前の通が探す約束の時" }];
const dc = boundaryDraftsOf(pairs, exam, ex);
t("今の表と左右が逆なら食い違い", dc[0].conflictWith === "pickup_x");
const md = boundaryDraftMd(dc, { builtAt: "2026-12-01T00:00:00Z", src: "x" });
t("食い違いは差分に出さず別に出す", md.includes("## 食い違い") && !md.includes(`id: "${dc[0].id}"`), md);
const md2 = boundaryDraftMd(ds, { builtAt: "2026-12-01T00:00:00Z", src: "x" });
t("差分は TS の行の形", md2.includes(`{ id: "${d.id}", aix: "property_send", vs: "property_recommendation"`) && md2.includes("効く q1,q2"), md2);
t("無い時", boundaryDraftMd([], { builtAt: "2026-12-01T00:00:00Z", src: "x" }).includes("無し"));
console.log(`aix-boundary-draft: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
