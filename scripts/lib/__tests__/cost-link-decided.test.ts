// 2026-12-01 作業員D: 決め済みの一覧の id は COST_LINKS にある物だけ・理由と日付つき
// 実行: npx tsx scripts/lib/__tests__/cost-link-decided.test.ts
import assert from "node:assert/strict";
import { COST_LINKS } from "../../cost-link-plan";
import { COST_LINK_DECIDED, costLinkDecidedOf } from "../cost-link-decided";

for (const [id, d] of Object.entries(COST_LINK_DECIDED)) {
  assert.ok(COST_LINKS.some((l) => l.id === id), id);
  assert.ok(d.reason && /^\d{4}-\d{2}-\d{2}$/.test(d.decidedAt) && d.by, id);
}
assert.equal(costLinkDecidedOf("spend_to_conductor")?.decision, "作らない");
assert.equal(costLinkDecidedOf("exam_actual_to_gate"), null);
console.log("cost-link-decided: ok");
