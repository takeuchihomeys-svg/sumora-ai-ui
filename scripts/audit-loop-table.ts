// scripts/audit-loop-table.ts — 輪の表を数える（作業員L・2026-11-30・LLM なし・DB なし・晩の仕事）
//   自動＝晩の費用0の仕事の台本（exam-night-jobs.nightZeroCostSteps）と毎朝の self-improve が回す台本。書く物: <exam-cache>/loop-table.json（gap-intake が読む穴・朝の1枚の1行）
//   実行: npx tsx scripts/audit-loop-table.ts [--write]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { examCacheRoot } from "./lib/llm-cassette";
import { nightZeroCostSteps } from "./lib/exam-night-jobs";
import { loopCellsOf, loopCountsOf, loopGapsOf, loopMorningLine, scriptsReferencedIn, LOOP_STAGE_JA, loopTableWithFoundations, cronScriptsOf } from "./lib/loop-table";
import { FOUNDATION_N } from "./lib/foundation-table";
import { withLoopExtra } from "./lib/loop-table-extra";

const auto = new Set<string>([
  ...nightZeroCostSteps("x.json").map((s) => s.args[0].replace(/^scripts\//, "").replace(/\.ts$/, "")),
  ...scriptsReferencedIn(readFileSync(join(__dirname, "self-improve.ts"), "utf8")),
  // 2026-12-02 作業員D: Vercel の cron が回している台本（vercel.json の crons の route.ts）
  ...cronScriptsOf(((JSON.parse(readFileSync(join(__dirname, "..", "vercel.json"), "utf8")) as { crons?: Array<{ path: string }> }).crons ?? []).map((c) => c.path), (p) => { try { return readFileSync(join(__dirname, "..", "app", ...p.replace(/^\//, "").split("/"), "route.ts"), "utf8"); } catch { return ""; } }),
]);
// 2026-11-30 作業員L: 土台の表の新しい分野も行にする（loopTableWithFoundations）
const cells = loopCellsOf(auto, (n) => existsSync(join(__dirname, `${n}.ts`)), withLoopExtra(loopTableWithFoundations(FOUNDATION_N))); // 2026-12-02 作業員D: 今ある台本を段に当てる上書き（loop-table-extra）
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const line = loopMorningLine(cells);
console.log(line);
const c = loopCountsOf(cells);
console.log(`  自動 ${c.自動}・手 ${c.手}・無い ${c.無い}（全 ${cells.length}）`);
for (const x of cells.filter((y) => y.state !== "自動")) console.log(`  ${x.state}  ${x.domain} ${LOOP_STAGE_JA[x.stage]}${x.scripts.length ? `（${x.scripts.join("・")}）` : ""}`);
if (process.argv.includes("--write")) writeFileSync(join(examCacheRoot(), "loop-table.json"), JSON.stringify({ at: new Date().toISOString(), cells, counts: c, gaps: loopGapsOf(cells, day), morning: line }, null, 1));
