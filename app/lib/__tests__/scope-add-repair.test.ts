// app/lib/__tests__/scope-add-repair.test.ts
// 2026-12-09 作業員E (b)②（SCOPE_ADD_REPAIR 既定 off）。ブレインが permanent・op=add と言った番に、P4／フォームの入れ替えを足した値へ直す計画。
// 実行: npx tsx app/lib/__tests__/scope-add-repair.test.ts（全 PASS で exit 0）
import { planScopeAddRepair, addAreaKeep, SCOPE_ADD_SOURCE } from "../scope-add-repair";

let pass = 0, fail = 0;
function t(name: string, cond: boolean, extra = "") {
  if (cond) { pass++; console.log(`  OK  ${name}`); }
  else { fail++; console.log(`  NG  ${name}${extra ? ` -- ${extra}` : ""}`); }
}
const eq = (name: string, a: unknown, b: unknown) => t(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

const SINCE = "2026-12-01T05:00:00Z";
const AT = "2026-12-01T05:00:20Z";
const ADD_FP = [{ item: "floor_plan" as const, op: "add" as const, quote: "広めのワンルームや1kとかならどうですか" }];

async function main() {
  console.log("■ 実物 c5622599（「なるほど、広めのワンルームや1kとかならどうですか？」・P4 が入れ替え）");
  {
    const OLD = "1DK希望（1Kでも8畳あれば可）";
    const NEW = "ワンルーム・1K";
    const rows = [{ changed_field: "floor_plan", old_value: OLD, new_value: NEW, created_at: AT, source_message_id: "p4:51bdf318" }];
    const plan = planScopeAddRepair(rows, { floor_plan: NEW }, SINCE, ADD_FP);
    eq("足した値に直す", plan.updates.floor_plan, `${OLD}・${NEW}`);
    t("記録の字", plan.notes.some((n) => n.includes("入れ替え")));
    eq("op=replace は直さない", planScopeAddRepair(rows, { floor_plan: NEW }, SINCE, [{ ...ADD_FP[0], op: "replace" }]).updates, {});
    eq("項目が違う（area の add）は直さない", planScopeAddRepair(rows, { floor_plan: NEW }, SINCE, [{ ...ADD_FP[0], item: "area" }]).updates, {});
    eq("今の値が履歴の後に変わった", planScopeAddRepair(rows, { floor_plan: "2LDK" }, SINCE, ADD_FP).updates, {});
    eq("ブリッジ等が書いた", planScopeAddRepair([{ ...rows[0], source_message_id: "brain_bridge:51bdf318" }], { floor_plan: NEW }, SINCE, ADD_FP).updates, {});
    eq("この発言より前の書き込み", planScopeAddRepair([{ ...rows[0], created_at: "2026-12-01T04:00:00Z" }], { floor_plan: NEW }, SINCE, ADD_FP).updates, {});
    eq("format の書き手も直す", planScopeAddRepair([{ ...rows[0], source_message_id: "format:51bdf318" }], { floor_plan: NEW }, SINCE, ADD_FP).updates.floor_plan, `${OLD}・${NEW}`);
  }
  console.log("■ 足しただけ・空");
  {
    const rows = [{ changed_field: "floor_plan", old_value: "1K", new_value: "1K・1DK", created_at: AT, source_message_id: "p4:x" }];
    eq("失った物が無い", planScopeAddRepair(rows, { floor_plan: "1K・1DK" }, SINCE, ADD_FP).updates, {});
    const empty = [{ changed_field: "floor_plan", old_value: "", new_value: "1K", created_at: AT, source_message_id: "p4:x" }];
    eq("前の値が空", planScopeAddRepair(empty, { floor_plan: "1K" }, SINCE, ADD_FP).updates, {});
    eq("items なし", planScopeAddRepair(rows, { floor_plan: "1K・1DK" }, SINCE, null).updates, {});
  }
  console.log("■ エリア");
  {
    eq("addAreaKeep", addAreaKeep("梅田・難波", "天王寺・難波"), "梅田・難波・天王寺");
    const rows = [{ changed_field: "desired_area", old_value: "梅田・難波", new_value: "天王寺", created_at: AT, source_message_id: "p4:y" }];
    const plan = planScopeAddRepair(rows, { desired_area: "天王寺" }, SINCE, [{ item: "area", op: "add", quote: "天王寺も" }]);
    eq("エリアも足す", plan.updates.desired_area, "梅田・難波・天王寺");
  }
  console.log("■ 印");
  {
    t("source の字", SCOPE_ADD_SOURCE === "scope:add（brain）");

  }
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
