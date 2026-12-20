// scripts/lib/__tests__/backplan-draft.test.ts — 逆算の計画の弱い所から 7割で決まる組を表の案に（#745・作業員A・2026-12-01）
import { backplanDraftsOf, backplanDraftMd, moveNameOf, type BackplanNodeJson, type NodeTurn } from "../backplan-draft";
let pass = 0, fail = 0;
const t = (n: string, ok: boolean, info?: unknown) => { if (ok) pass++; else { fail++; console.log(`  NG ${n} → ${JSON.stringify(info)}`); } };
const tu = (id: string, node: string, act: string, cust: string, exam = false): NodeTurn => ({ conv: id, node, act, axes: { cust }, ...(exam ? { examId: id } : {}) });

t("一手の名前", moveNameOf("aix:estimate_sheet") === "estimate_sheet" && moveNameOf("2段:pickup") === "property_send" && moveNameOf("返信") === "返信" && moveNameOf("x") === "その他");
const nodes: BackplanNodeJson[] = [
  { node: "proposing", n: 30, counts: { 外れ: 12 }, weak: [{ value: "費用", n: 8, top: "外れ", share: 0.88 }, { value: "検討", n: 6, top: "外れ", share: 0.83 }], plan: { axis: { axis: "cust" } } },
  { node: "estimate", n: 10, counts: {}, weak: [{ value: "お礼", n: 3, top: "外れ", share: 1 }], plan: { axis: { axis: "cust" } } },
  { node: "hearing", n: 10, counts: {}, weak: [], plan: { axis: null } },
];
const turns: NodeTurn[] = [
  ...Array.from({ length: 7 }, (_, i) => tu(`a${i}`, "proposing", "aix:estimate_sheet", "費用")), tu("a7", "proposing", "返信", "費用"),
  ...Array.from({ length: 3 }, (_, i) => tu(`b${i}`, "proposing", "返信", "検討")), ...Array.from({ length: 3 }, (_, i) => tu(`c${i}`, "proposing", "aix:viewing_invite", "検討")),
  tu("d0", "estimate", "返信", "お礼"), tu("d1", "estimate", "返信", "お礼"),
];
const exam: NodeTurn[] = [tu("q1", "proposing", "AIX:estimate_sheet", "費用", true), tu("q2", "proposing", "AIX:estimate_sheet", "費用", true), tu("q3", "proposing", "返信", "検討", true), tu("q4", "estimate", "返信", "お礼", true)];
const ds = backplanDraftsOf(nodes, turns, exam);
const cost = ds.find((d) => d.value === "費用")!, kentou = ds.find((d) => d.value === "検討")!, orei = ds.find((d) => d.value === "お礼")!;
t("7割以上・5番以上で決まる → 表の行", cost.decided && cost.move === "estimate_sheet" && cost.share === 0.88 && cost.n === 8 && !!cost.row?.why.includes("88%"), cost);
t("効く＝同じ駅・同じ値・正解がその一手／守り＝同じ駅で値が違う", JSON.stringify(cost.eff) === JSON.stringify(["q1", "q2"]) && JSON.stringify(cost.guard) === JSON.stringify(["q3"]), cost);
t("一手が割れる → 質問の下書き", !kentou.decided && !!kentou.question && kentou.question.includes("返信 3") && kentou.row === null, kentou);
t("5番未満 → 数を集める（質問にしない）", !orei.decided && orei.question === null && orei.n === 2, orei);
t("分ける軸の無い駅は出さない", !ds.some((d) => d.node === "hearing"));
const md = backplanDraftMd(ds, { builtAt: "2026-12-01T00:00:00Z", src: "x" });
t("md: 表の案は TS の形", md.includes('{ node: "proposing", axis: "cust", value: "費用", move: "estimate_sheet"') && md.includes("BACKPLAN_GROUP_MOVE"), md);
t("md: 質問・数が足りない組を別に", md.includes("## 竹内さんへの質問の下書き") && md.includes("## 数が足りない組"));
t("md: 無い時", backplanDraftMd([], { builtAt: "2026-12-01T00:00:00Z", src: "x" }).includes("無し"));
console.log(`backplan-draft: ${pass} 通過 / ${fail} 失敗`);
if (fail) process.exit(1);
