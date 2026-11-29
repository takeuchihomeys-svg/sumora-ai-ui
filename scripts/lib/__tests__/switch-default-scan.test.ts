// npx tsx scripts/lib/__tests__/switch-default-scan.test.ts
// 2026-11-29 作業員L: 段階で読む形（stagedOn）もスイッチの既定に数える（#870 で移した BRAIN_SEVEN_FIELDS・SITUATION_TIMELINE_WIDE が「なし」になった）
import assert from "node:assert/strict";
import { scanSwitchDefaults } from "../switch-default-scan";
const src = (text: string) => ({ path: "app/lib/x.ts", text });
const r = scanSwitchDefaults(["A_SW", "B_SW", "C_SW", "D_SW"], [
  src('export const a = (env: Env) => stagedOn("A_SW", env, STAGE_OFF);'),
  src('export const b = (env: Env) => stagedOn("B_SW", env, STAGE_ALL);'),
  src('export const c = () => stagedOn("C_SW");'),
  src('export const d = (env: Env) => (env.D_SW ?? "").trim().toLowerCase() !== "off";'),
]);
assert.deepEqual(r.map((x) => [x.name, x.def]), [["A_SW", "off"], ["B_SW", "on"], ["C_SW", "off"], ["D_SW", "on"]]);
console.log("switch-default-scan ok 4");
