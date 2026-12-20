// app/lib/__tests__/decided-not-reflected.test.ts
// 実行: npx tsx app/lib/__tests__/decided-not-reflected.test.ts（自己完結ハーネス。全 PASS で exit 0）
//
// 2026-12-10 作業員F（統括役の頼み）: ★（決めの向きが off かも）に「既定 off」等の作りの状態を数えない。
// 材料は 12/10 朝に目で読んだ★10 の本文の一節（全部 on 側の決めだった）と、off 側の決めの言い方。
import { offDecisionHint, switchesIn, classifyEnvSwitch, isDecisionRow } from "../../../scripts/decided-not-reflected";

let passed = 0, failed = 0; const failures: string[] = [];
function it(name: string, fn: () => void) {
  try { fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`); console.log(`  ✗ ${name}\n      ${e instanceof Error ? e.message : String(e)}`); }
}
function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} !== ${JSON.stringify(b)}`); }

it("作りの状態（既定 off・まだ off のまま・=off で確かめる）は★にしない（12/10 朝の★10 の一節）", () => {
  const onSide = [
    "スイッチ SEARCH_MODE_AREA_READING（既定 off・SEARCH_MODE_BRAIN が on の時だけ効く）。",
    "TIME_MAP_MGMT_CLOSED_LINE（作業員L2・既定 off）の線はこの形にそろえる。",
    "関わる直し: REACTION_PASS_WIDE（反応の網を広げてパスを読む・既定 off）・試験の問題 q496。",
    "前の線は FAR_MOVE_IN_SEARCH_NOW=off で確かめる形に。ROUTE_MOVE_IN_LATER_SPLIT はまだ既定 off。",
    "BRAIN_RULE6_OPEN_PROMISE でこの形に替える（既定 off・12/09 晩に試験・悪化0・効きありなら Claude の確かめの後に all）。",
    "戻す時は KEEP_WARM_BUSY=off。",
  ];
  for (const t of onSide) eq(offDecisionHint(t), false);
});

it("決めの向きが off の言い方は★にする", () => {
  eq(offDecisionHint("KEEP_WARM は止めると決めた（9/19 竹内さん）"), true);
  eq(offDecisionHint("SUGGEST_NEXT_ACTION_LLM は off のままにする"), true);
  eq(offDecisionHint("DRAFT_BLOCK_BY_TASK は使わないと決定"), true);
});

it("switchesIn: 同じ文でスイッチごとに★を付ける・鍵の名前は拾わない", () => {
  const r = switchesIn("SEARCH_MODE_AREA_READING（既定 off）。NEXT_PUBLIC_SUPABASE_URL は鍵。KEEP_WARM は止めると決めた");
  eq(r.map((x) => x.sw), ["SEARCH_MODE_AREA_READING", "KEEP_WARM"]);
  eq(r.find((x) => x.sw === "SEARCH_MODE_AREA_READING")?.offHint, false);
});

it("classifyEnvSwitch: 既定 on／既定 off＋戻す注記／既定 off・注記なし", () => {
  eq(classifyEnvSwitch("A_X", ['  return (process.env.A_X ?? "").trim().toLowerCase() !== "off";']), "A");
  eq(classifyEnvSwitch("B_X", ['  // 戻す: B_X=on', '  if (process.env.B_X !== "on") return;']), "B");
  eq(classifyEnvSwitch("C_X", ['  return (process.env.C_X ?? "").trim().toLowerCase() === "on";']), "C");
  eq(classifyEnvSwitch("V_X", ['  const n = Number(process.env.V_X);']), "V");
});

it("isDecisionRow: 題の札か竹内さんの決め／決定／承認", () => {
  eq(isDecisionRow({ title: "【決定】見積の約束の後の催促はすぐ見積書の AIX", insight: "", context: "" }), true);
  eq(isDecisionRow({ title: "実装の知見", insight: "竹内さんの決め（12/09）: …", context: "" }), true);
  eq(isDecisionRow({ title: "実装の知見", insight: "作業員の調べ", context: "" }), false);
});

console.log(`\n${failed === 0 ? "✅ 全 PASS" : "❌ 失敗あり"}  ${passed} passed / ${failed} failed`);
if (failed) { failures.forEach((f) => console.log(`  - ${f}`)); process.exit(1); }
