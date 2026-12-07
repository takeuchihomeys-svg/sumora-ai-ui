// 実行: npx tsx scripts/lib/__tests__/cost-link-plan.test.ts（輪の表 費用の④つなぎ）
import assert from "node:assert/strict";
import { COST_LINKS, costLinkStatus, type CostLink } from "../../cost-link-plan";

const L = (o: Partial<CostLink>): CostLink => ({ id: "x", monitor: "m", monitorWhere: "w", dest: "振り分け", destWhere: "d", probe: /needle/, files: ["a.ts"], plan: "", measure: "", switchName: "", mark: "", needsOwner: false, ...o });
assert.equal(costLinkStatus(L({}), () => "has needle"), "届く");
assert.equal(costLinkStatus(L({}), () => "nothing"), "届かない");
// 読む側の部品がこの作業ツリーに無い時は「確かめられない」
assert.equal(costLinkStatus(L({ presence: /PART/ }), () => "needle"), "確かめられない");
// 関数の中だけを見る（同じファイルの別の所の語に当てない）
const file = "export function budgetDecision() {\n  return 1;\n}\n/** 見込み needle */\nexport function other() {}\n";
assert.equal(costLinkStatus(L({ within: "export function budgetDecision" }), () => file), "届かない");
assert.equal(costLinkStatus(L({ within: "export function other" }), () => file.replace("{}", "{ needle }")), "届く");
// 表: 届かない所には案と物差しがあり、質を落とす向きの所は竹内さんの決めが要る
for (const l of COST_LINKS) if (l.plan !== "（届いている）" && !l.plan.startsWith("（届いている")) assert.ok(l.measure && l.switchName, l.id);
assert.ok(COST_LINKS.find((l) => l.id === "spend_to_conductor")!.needsOwner);
assert.ok(!COST_LINKS.find((l) => l.id === "exam_actual_to_gate")!.needsOwner);
console.log("cost-link-plan: PASS");
