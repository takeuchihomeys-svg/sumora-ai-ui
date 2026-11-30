// 実行: npx tsx scripts/lib/__tests__/morning-a-digest.test.ts（作業員A の晩の読みの朝の1枚）
import assert from "node:assert/strict";
import { plansOf, classifyPlan, collectQuestions } from "../../morning-a-digest";

const g = { value: "探す約束", n: 7, top: "2段:check", share: 0.86 };
// どの台本の形でも plan を名前つきで拾う
const ps = plansOf("branches.json", { branches: [{ branch: "brought_property", name: "持ち込み", plan: { decidedGroups: [g] } }, { branch: "negotiation", name: "交渉", plan: { decidedGroups: [], needsData: true } }] });
assert.deepEqual(ps.map((p) => p.name), ["branches｜持ち込み（分:brought_property）", "branches｜交渉（分:negotiation）"]);
assert.equal(classifyPlan("b", ps[0].name, ps[0].plan)!.kind, "decided");
assert.equal(classifyPlan("b", ps[1].name, ps[1].plan)!.kind, "data");
// 決めに行く時: goGroups（決めに行った側）だけを決まった組に・質問を出さなかった駅は「決めが要る」に入れない
const cw = plansOf("closing.json", { stations: [{ station: "estimate", goGroups: [], asked: false, plan: { decidedGroups: [{ ...g, top: "決めに行かない" }], needsOwner: true } }] });
assert.equal(classifyPlan("c", cw[0].name, cw[0].plan), null);
// 逆算の計画: weak（外れの組）だけ・質問は出さない
const bp = plansOf("backplan.json", { nodes: [{ node: "estimate", weak: [], plan: { decidedGroups: [{ ...g, top: "合う" }], needsOwner: true } }] });
assert.equal(classifyPlan("p", bp[0].name, bp[0].plan), null);
// 質問は見出しで重ねずに1つの所へ（見出しは1段下げる）
const qs = collectQuestions([{ file: "q1.md", text: "# t\n\n## 条件変更\n質問A\n\n## 審査\n質問B\n" }, { file: "q2.md", text: "## 条件変更\n重なり\n" }]);
assert.equal(qs.length, 2); assert.ok(qs[0].startsWith("### 条件変更") && qs[0].includes("出所: q1.md"), qs[0]);
console.log("morning-a-digest: PASS");
