// npx tsx scripts/lib/__tests__/stage-coverage.test.ts
// 2026-11-27 作業員L（竹内さんの決め 11/27「on の部品は段階で読む」・作業員A と分けた）: 新しい部品のスイッチは段階（stagedOn／stageOnNow／stageOn）で読む。
//   今ある物（stage-coverage-allowlist.json）は警告だけ・一覧に無い新しいスイッチを env だけで読んだらこのテストで止める
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { envSwitchesInCode, stagedSwitchesInCode, stageCoverage, scanDir, stagedOnNamesInCode, stagedNameCheck, scanStagedOnNames } from "../stage-coverage";

assert.deepEqual(envSwitchesInCode('(env.A_ON ?? "").trim().toLowerCase() === "on"; (env.B_ON ?? "").trim().toLowerCase() !== "off"; process.env.C_X === "on"'), ["A_ON", "B_ON", "C_X"], "既定 on も既定 off も拾う");
assert.deepEqual(stagedSwitchesInCode('stagedOn("A_ON", env); await stageOnNow("B_ON", conv, x); stageOn("C_X", c, env); stageOn(name, c, env)'), ["A_ON", "B_ON", "C_X"], "名前を直書きした呼び出しだけ（変数は数えない）");
assert.deepEqual(stageCoverage(["A_ON", "B_ON", "C_X", "EXAM_T"], new Set(["A_ON"]), new Set(["B_ON"])), { staged: ["A_ON"], allowed: ["B_ON"], fresh: ["C_X"] }, "試験の道具の切り替え（EXAM_）は数えない");
const allow = new Set(((JSON.parse(readFileSync(join(__dirname, "..", "stage-coverage-allowlist.json"), "utf8")) as { switches?: string[] }).switches ?? []));
const r = scanDir(join(__dirname, "..", "..", "..", "app", "lib"));
const c = stageCoverage(r.env, new Set(r.staged), allow);
if (c.allowed.length) console.log(`  ⚠ 段階で読んでいないスイッチ（今ある物・警告だけ）${c.allowed.length}`);
assert.deepEqual(c.fresh, [], `新しいスイッチが env だけで読まれている: ${c.fresh.join(",")}（段階 stagedOn("X") で読む・竹内さんの決め 11/27）`);
// 2026-11-27 A の名簿（STAGED_SWITCHES）との突き合わせ・段階で読むようになった物は許しの一覧から外す
assert.deepEqual(stagedOnNamesInCode('stagedOn("A_ON", env, S); stageOn("B_ON", c, env); stagedOn(n, env)'), ["A_ON"], "名簿の突き合わせは stagedOn の直書きだけ");
assert.deepEqual(stagedOnNamesInCode('const g = globalThis.__switchStagedOn; const name = "H_ON"; remStaged("R_ON", env); x = { staged: "C_ON" }'), ["C_ON", "H_ON", "R_ON"], "画面から読まれる表の段階の形（globalThis.__switchStagedOn）も数える");
assert.deepEqual(stagedOnNamesInCode('return stagedOnGlobal("SG_ON", env); stagedOnGlobalX("NO_ON")'), ["SG_ON"], "D の staged-global の口 stagedOnGlobal(\"X\") も数える（12/06）");
assert.deepEqual(stagedOnNamesInCode('const name = "H_ON"; remStaged("R_ON", env)'), [], "__switchStagedOn の無いファイルの name = は数えない");
assert.deepEqual(stagedOnNamesInCode('const SW = { a: { name: "T_ON", mark: "t" } }; const on = (p) => stagedOn(SW[p].name, env);'), ["T_ON"], "名前の表を通して段階で読む形（D の relation-wire・12/01）");
assert.deepEqual(stagedOnNamesInCode('const g = globalThis.__switchStagedOn; return g ? g("G_ON", env, { kind: "off" }) : false'), ["G_ON"], "g(\"X\") の形も数える（A の listing-equipment・11/30）");
assert.deepEqual(stagedOnNamesInCode('export const PK_SWITCH = "PK_ON"; export const on = (env) => stagedOnGlobal(PK_SWITCH, env); const f = (name) => stagedOn(name, env)'), ["PK_ON"], "同じファイルの定数に置いた名前も数える・引数の変数は数えない（W1 の AIX_PICKER_MOVE_1219・12/23）");
assert.deepEqual(stagedNameCheck(["A_ON", "B_ON"], new Set(["A_ON", "C_ON"]), new Set(["C_ON", "D_ON"])), { listedOnly: ["B_ON"], unlisted: ["C_ON"], staleAllow: ["C_ON"] });
{
  const { STAGED_SWITCHES } = require("../../../app/lib/switch-stage") as typeof import("../../../app/lib/switch-stage");
  const k = stagedNameCheck(STAGED_SWITCHES.map((x) => x.name), new Set(scanStagedOnNames(join(__dirname, "..", "..", "..", "app", "lib"))), new Set(r.staged.filter((x) => allow.has(x))));
  // 2026-11-30 作業員L（merge-1130）: app/api で読む物（VIEWING_SYNC・POST /api/viewings）も「段階で読んでいる」に数える（許しの一覧の点検は今までどおり app/lib だけ）
  const apiStaged = new Set([...scanStagedOnNames(join(__dirname, "..", "..", "..", "app", "api")), ...scanStagedOnNames(join(__dirname, "..", ".."))]); // 2026-11-30: scripts で読む物（A の EXAM_GATE_ACTUAL_RATIO・BUDGET_FORECAST_ADVICE）も
  // 2026-12-04 作業員L 2代目（merge-2100-1204）: rollout.stageOnNow("X", 会話) で読む物（A の PICKUP_AUTO_ANALYZE_ALL）も段階で読んでいる（scanDir の staged に入る）
  const viaNow = new Set(r.staged);
  assert.deepEqual(k.listedOnly.filter((x) => !apiStaged.has(x) && !viaNow.has(x)), [], `名簿にあるのに stagedOn で読んでいない: ${k.listedOnly.join(",")}`);
  assert.deepEqual(k.unlisted, [], `stagedOn で読んでいるのに名簿（STAGED_SWITCHES）に無い: ${k.unlisted.join(",")}（rollout-watch が見張らない）`);
  assert.deepEqual(k.staleAllow, [], `段階で読むようになったのに許しの一覧に残っている: ${k.staleAllow.join(",")}（stage-coverage-allowlist.json から外す）`);
}
console.log("stage-coverage ok 13");
