// npx tsx scripts/lib/__tests__/stage-reach.test.ts
// 2026-12-11 作業員D（統括役の頼み・静かな網）: 段の表（rollout_overrides）にあるのに env だけで読む・空の表で読む名前を数える（表の段が本番に届かない）
import assert from "node:assert/strict";
import { envReadNamesInCode, emptyTableStageOnNames, addStageReach, tableReaches, overrideEnvOnly, overrideEnvOnlyLines, type StageReach } from "../stage-coverage";

const fresh = (): StageReach => ({ envRead: new Set(), stagedRead: new Set(), emptyTable: new Set() });

assert.deepEqual(envReadNamesInCode('(env.A_ON ?? "").trim() === "on"; process.env.B_X; env["C_Y"]; Number(env.D_N ?? "20")'), ["A_ON", "B_X", "C_Y", "D_N"], "env の読みは形を問わない");
assert.deepEqual(emptyTableStageOnNames('stageOn("AUTO_GATE_X", null, env, []) && stageOn("OK_X", c, env, overrides)'), ["AUTO_GATE_X"], "空の表 [] を渡す stageOn だけ");

// 12/11 朝の実物の形（#118 UNSEND_REFRESH・#331 TODO_TWO_LINE・#812 AUTO_GATE_REQUIRE_FC_STATE・#173 BRAIN_DEPTH_V2）
const r = fresh();
addStageReach(r, 'export function unsendRefreshOn(env) { return (env.UNSEND_REFRESH ?? "").trim().toLowerCase() === "on"; }');
addStageReach(r, 'const g = globalThis.__switchStagedOn; if (g) return g("TODO_TWO_LINE", env, { kind: "off" }); return (env.TODO_TWO_LINE ?? "").trim().toLowerCase() === "on";');
addStageReach(r, 'if (stageOn("AUTO_GATE_REQUIRE_FC_STATE", null, env, []) && x == null) return "final_check_unknown";');
addStageReach(r, 'if (stagedOnGlobal("BRAIN_DEPTH_V2", env)) {}');
addStageReach(r, 'const v = (env.BRAIN_MATERIAL_CLASH ?? "").trim(); return v === "off" ? "off" : "shadow";');
const table = [
  { switch_name: "UNSEND_REFRESH", stage: "all" },
  { switch_name: "TODO_TWO_LINE", stage: "all" },
  { switch_name: "AUTO_GATE_REQUIRE_FC_STATE", stage: "all" },
  { switch_name: "BRAIN_DEPTH_V2", stage: "all" },
  { switch_name: "BRAIN_MATERIAL_CLASH", stage: "off" },
  { switch_name: "GONE_SWITCH_X", stage: "all" },
];
const eo = overrideEnvOnly(table, r);
assert.deepEqual(eo.map((x) => `${x.name}:${x.how}`), ["AUTO_GATE_REQUIRE_FC_STATE:empty_table", "BRAIN_MATERIAL_CLASH:env_only", "UNSEND_REFRESH:env_only"], "env だけ・空の表を拾い、段階で読む物とコードに無い名前は拾わない");
assert.ok(tableReaches("TODO_TWO_LINE", r) && tableReaches("BRAIN_DEPTH_V2", r), "段階で読む名前は表が届く（switch-life が表の段を重ねる）");
assert.ok(!tableReaches("UNSEND_REFRESH", r) && !tableReaches("AUTO_GATE_REQUIRE_FC_STATE", r), "env だけ・空の表は表が届かない（重ねない）");
// 直した後（stagedOnGlobal で読む）は拾わない
addStageReach(r, 'return stagedOnGlobal("UNSEND_REFRESH", env);');
assert.ok(!overrideEnvOnly(table, r).some((x) => x.name === "UNSEND_REFRESH"), "段階で読むようにしたら網から外れる");
const lines = overrideEnvOnlyLines(eo, 10);
assert.match(lines[0], /表が届かない 2・表で off 1/, "表で off の物は害が無いので別に数える");
assert.equal(lines.length, 3);
console.log("stage-reach ok 9");
